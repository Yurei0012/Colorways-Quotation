from flask import Blueprint, jsonify

from db import IntegrityError, get_db, iso, now_str
from routes import archive
from security import (ACCESS_KEYS, EMAIL_RE, access_of, body, decrypt_password, encrypt_password, fail, hash_password, log,
                      require, s, valid_id)

bp = Blueprint("employees", __name__, url_prefix="/api")


def _row(r):
    return {"id": str(r["id"]), "name": r["name"], "email": r["email"], "access": access_of(r), "createdAt": iso(r["created_at"])}


def _access(data):
    raw = data.get("access")
    raw = raw if isinstance(raw, dict) else {}
    return {key: bool(raw.get(key)) for key in ACCESS_KEYS}


def _email_taken(db, email, exclude=None):
    return db.one("SELECT id FROM users WHERE (LOWER(email) = %s OR LOWER(account) = %s) AND id <> %s",
                  (email.lower(), email.lower(), exclude or 0))


@bp.get("/employees")
@require(admin=True)
def list_employees():
    rows = get_db().all("SELECT * FROM users WHERE role = %s ORDER BY id", ("employee",))
    return jsonify(employees=[_row(r) for r in rows])


@bp.post("/employees")
@require(admin=True)
def create():
    data, db = body(), get_db()
    email, name = s(data, "email", 190, True, "an email address"), s(data, "name", 120, True, "the employee's name")
    password = str(data.get("password") or "")
    if not EMAIL_RE.match(email):
        fail("Enter a valid email address.")
    if len(password) < 8:
        fail("Use at least 8 characters.")
    if _email_taken(db, email):
        fail("That email already has an account.", 409)
    if db.one("SELECT id FROM archive WHERE entity_type = %s AND LOWER(subtitle) = %s", ("employee", email.lower())):
        fail("That email belongs to an employee in the Archive. Restore or permanently delete them first.", 409)
    access, stamp = _access(data), now_str()
    try:
        new_id = db.run(
            "INSERT INTO users (role, account, name, email, password_hash, password_enc, access_quotation, access_inventory, "
            "access_saved, access_clients, access_settings, created_at, updated_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
            ("employee", email, name, email, hash_password(password), encrypt_password(password),
             *[int(access[k]) for k in ACCESS_KEYS], stamp, stamp))
    except IntegrityError:
        fail("That email already has an account.", 409)
    log("Added Employee", "Administration", f"Created an account for {name} ({email}).")
    return jsonify(employee=_row(db.one("SELECT * FROM users WHERE id = %s", (new_id,)))), 201


def _employee(db, emp_id):
    row = db.one("SELECT * FROM users WHERE id = %s AND role = %s", (valid_id(emp_id), "employee"))
    if not row:
        fail("That employee no longer exists.", 404)
    return row


@bp.put("/employees/<emp_id>/access")
@require(admin=True)
def set_access(emp_id):
    db = get_db()
    row = _employee(db, emp_id)
    access = _access(body())
    db.run("UPDATE users SET access_quotation=%s, access_inventory=%s, access_saved=%s, access_clients=%s, "
           "access_settings=%s, updated_at=%s WHERE id=%s", (*[int(access[k]) for k in ACCESS_KEYS], now_str(), row["id"]))
    log("Updated Access", "Administration", f"Updated workspace edit access for {row['name']}.")
    return jsonify(employee=_row(db.one("SELECT * FROM users WHERE id = %s", (row["id"],))))


@bp.get("/employees/<emp_id>/password")
@require(admin=True)
def reveal_password(emp_id):
    row = _employee(get_db(), emp_id)
    password = decrypt_password(row["password_enc"] or "")
    if password is None:
        fail("This password can't be shown. Ask the employee to reset it.", 404)
    return jsonify(password=password)


@bp.delete("/employees/<emp_id>")
@require(admin=True)
def delete(emp_id):
    db = get_db()
    row = _employee(db, emp_id)
    archive.add("employee", row["id"], row["name"] or row["email"], row["email"], row)
    db.run("DELETE FROM users WHERE id = %s", (row["id"],))
    db.run("DELETE FROM password_resets WHERE user_id = %s", (row["id"],))
    log("Deleted Employee", "Administration", f"Moved the account for {row['name']} ({row['email']}) to the Archive.")
    return jsonify(ok=True)


def restore(db, p):
    if db.one("SELECT id FROM users WHERE LOWER(email) = %s OR LOWER(account) = %s", (p["email"].lower(), p["email"].lower())):
        raise IntegrityError("email in use")
    cols = ["id", "role", "account", "name", "email", "password_hash", "password_enc", "access_quotation",
            "access_inventory", "access_saved", "access_clients", "access_settings", "created_at", "updated_at"]
    if db.one("SELECT id FROM users WHERE id = %s", (p["id"],)):
        cols.remove("id")
    db.run(f"INSERT INTO users ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))})", [p[c] for c in cols])
