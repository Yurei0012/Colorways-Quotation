import secrets

from flask import Blueprint, current_app, jsonify

from db import IntegrityError, get_db, insert_row, iso, now_str
from routes import archive
from security import (ACCESS_KEYS, EMAIL_RE, MailError, access_of, actor_name, begin_idempotency, body, fail,
                      hash_password, log, notify, person_name, require, s, send_mail, valid_id)

bp = Blueprint("employees", __name__, url_prefix="/api")
ACCESS_LINKS = {
    "quotation": "quotation.php",
    "inventory": "inventory.php",
    "saved": "savedquotations.php",
    "clients": "clients.php",
    "settings": "settings.php",
}


def _row(r):
    return {"id": str(r["id"]), "name": r["name"], "email": r["email"], "access": access_of(r), "createdAt": iso(r["created_at"])}


def _access(data):
    raw = data.get("access")
    raw = raw if isinstance(raw, dict) else {}
    access = {key: bool(raw.get(key)) for key in ACCESS_KEYS}
    access["databaseBackup"] = bool(raw.get("databaseBackup")) and access["settings"]
    return access


def _email_taken(db, email, exclude=None):
    return db.one("SELECT id FROM users WHERE (LOWER(email) = %s OR LOWER(account) = %s) AND id <> %s",
                  (email.lower(), email.lower(), exclude or 0))


@bp.get("/employees")
@require(admin=True)
def list_employees():
    rows = get_db().all("SELECT * FROM users WHERE role = %s ORDER BY id", ("employee",))
    return jsonify(employees=[_row(r) for r in rows])


TEMP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"


def temp_password():
    """10 characters, always with a capital, a small letter and a digit (no look-alikes such as 0/O or l/1)."""
    while True:
        pw = "".join(secrets.choice(TEMP_ALPHABET) for _ in range(10))
        if any(c.isupper() for c in pw) and any(c.islower() for c in pw) and any(c.isdigit() for c in pw):
            return pw


def credentials_email(name, email, password):
    url = current_app.config["SITE_URL"] + "/login.php"
    text = (f"Hello {name},\n\nAn account was created for you on the Colorways Quotation System.\n\n"
            f"  Username: {email}\n  Temporary password: {password}\n  Sign in at: {url}\n\n"
            "You will be asked to choose your own password the first time you sign in.\n")
    html = (f"<p>Hello {name},</p><p>An account was created for you on the <b>Colorways Quotation System</b>.</p>"
            f"<table cellpadding='6' style='border:1px solid #ddd;border-collapse:collapse'>"
            f"<tr><td>Username</td><td><b>{email}</b></td></tr>"
            f"<tr><td>Temporary password</td><td><b style='font-family:monospace'>{password}</b></td></tr></table>"
            f"<p><a href='{url}'>Sign in here</a>. You will be asked to choose your own password the first time you sign in.</p>")
    return text, html


@bp.post("/employees")
@require(admin=True)
def create():
    data, db = body(), get_db()
    replay = begin_idempotency(db, data)
    if replay:
        return jsonify(replay["body"]), replay["status"]
    email, name = s(data, "email", 190, True, "an email address"), person_name(data, "name", 120, "the employee's name")
    if not EMAIL_RE.match(email):
        fail("Enter a valid email address.")
    if _email_taken(db, email):
        fail("That email already has an account.", 409)
    if db.one("SELECT id FROM archive WHERE entity_type = %s AND LOWER(subtitle) = %s", ("employee", email.lower())):
        fail("That email belongs to an employee in the Archive. Restore or permanently delete them first.", 409)
    access, stamp, password = _access(data), now_str(), temp_password()
    try:
        new_id = db.run(
            "INSERT INTO users (role, account, name, email, password_hash, must_change, access_quotation, "
            "access_inventory, access_saved, access_clients, access_settings, access_database_backup, created_at, updated_at) "
            "VALUES (%s, %s, %s, %s, %s, 1, %s, %s, %s, %s, %s, %s, %s, %s)",
            ("employee", email, name, email, hash_password(password),
             *[int(access[k]) for k in ACCESS_KEYS], int(access["databaseBackup"]), stamp, stamp))
    except IntegrityError:
        fail("That email already has an account.", 409)

    # The account exists either way; the e-mail with the username + temporary password goes out through PHPMailer.
    status, error = "failed", ""
    try:
        text, html = credentials_email(name, email, password)
        status = "sent" if send_mail(email, "Your Colorways account details", text, html) == "sent" else "console"
    except MailError as exc:
        error = str(exc)
    granted = ", ".join(k for k in ACCESS_KEYS if access[k]) or "none (restricted)"
    log("Added Employee", "Administration",
        f"Registered {name} ({email}).\nWorkspace access: {granted}.\n"
        + {"sent": "Account details and a temporary password were e-mailed.",
           "console": "E-mail sending is switched off; the temporary password was provided to the administrator.",
           "failed": f"The e-mail could not be sent ({error})."}[status],
        affected_type="employee", affected_id=new_id, updated={"name": name, "email": email, "access": access})
    notify("employee", "New employee registered", f"{name} ({email}) was registered.", "employees.php",
           target_type="employee", target_id=new_id)
    out = {"employee": _row(db.one("SELECT * FROM users WHERE id = %s", (new_id,))), "emailStatus": status, "emailError": error}
    if status != "sent":
        out["tempPassword"] = password   # shown once so the admin can pass it on
    return jsonify(out), 201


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
    invalidating = any(row[f"access_{key}"] for key in ACCESS_KEYS) and not any(access[key] for key in ACCESS_KEYS)
    db.run("UPDATE users SET access_quotation=%s, access_inventory=%s, access_saved=%s, access_clients=%s, "
           "access_settings=%s, access_database_backup=%s, session_version=session_version + %s, updated_at=%s WHERE id=%s",
           (*[int(access[k]) for k in ACCESS_KEYS], int(access["databaseBackup"]), int(invalidating), now_str(), row["id"]))
    db.run("DELETE FROM trusted_devices WHERE user_id = %s", (row["id"],))
    log("Updated Access", "Administration", f"Updated workspace edit access for {row['name']}.",
        affected_type="employee", affected_id=row["id"],
        previous=access_of(row), updated=access)
    granted = ", ".join(key for key in ACCESS_KEYS if access[key]) or "none (restricted)"
    notify("employee", f"Workspace access updated: {row['name']}",
           f"{actor_name()} changed access to {granted}.", "employees.php",
           target_type="employee", target_id=row["id"])
    if any(access.values()):
        workspace = next(key for key in ACCESS_KEYS if access[key])
        link = ACCESS_LINKS[workspace]
        notify("employee", "Your workspace access was updated",
               f"{actor_name()} changed your access to {granted}.", link, user_id=row["id"],
               target_type="workspace", target_id=workspace)
    return jsonify(employee=_row(db.one("SELECT * FROM users WHERE id = %s", (row["id"],))))


@bp.post("/employees/<emp_id>/password-reset")
@require(admin=True)
def reset_employee_password(emp_id):
    db = get_db()
    row = _employee(db, emp_id)
    password, stamp = temp_password(), now_str()
    db.run("UPDATE users SET password_hash = %s, must_change = 1, updated_at = %s WHERE id = %s",
           (hash_password(password), stamp, row["id"]))
    db.run("UPDATE password_resets SET used = 1 WHERE user_id = %s", (row["id"],))
    db.run("DELETE FROM trusted_devices WHERE user_id = %s", (row["id"],))
    status, error = "failed", ""
    try:
        text, html = credentials_email(row["name"], row["email"], password)
        status = "sent" if send_mail(row["email"], "Your Colorways password was reset", text, html) == "sent" else "console"
    except MailError as exc:
        error = str(exc)
    delivery_message = {
        "sent": "A temporary password was e-mailed.",
        "console": "E-mail sending is switched off; the temporary password was provided to the administrator.",
        "failed": f"The e-mail could not be sent ({error}).",
    }[status]
    log("Reset Password", "Administration",
        f"Reset the password for {row['name']} ({row['email']}). {delivery_message}")
    notification_message = f"{actor_name()} reset the password for {row['email']}. {delivery_message}"
    if status == "failed":
        notification_message += " The temporary password was provided to the administrator."
    notify("employee", f"Employee password reset: {row['name']}", notification_message, "employees.php",
           target_type="employee", target_id=row["id"])
    result = {"emailStatus": status, "emailError": error}
    if status != "sent":
        result["tempPassword"] = password
    return jsonify(result)


@bp.delete("/employees/<emp_id>")
@require(admin=True)
def delete(emp_id):
    db = get_db()
    row = _employee(db, emp_id)
    db.run("UPDATE users SET session_version = session_version + 1, updated_at = %s WHERE id = %s",
           (now_str(), row["id"]))
    row = db.one("SELECT * FROM users WHERE id = %s", (row["id"],))
    archive_id = archive.add("employee", row["id"], row["name"] or row["email"], row["email"], row)
    db.run("DELETE FROM users WHERE id = %s", (row["id"],))
    db.run("DELETE FROM password_resets WHERE user_id = %s", (row["id"],))
    db.run("DELETE FROM profile_codes WHERE user_id = %s", (row["id"],))
    db.run("DELETE FROM trusted_devices WHERE user_id = %s", (row["id"],))
    log("Deleted Employee", "Administration", f"Moved the account for {row['name']} ({row['email']}) to the Archive.")
    notify("employee", f"Employee archived: {row['name']}", f"{actor_name()} moved the account to the Archive.", "archive.php",
           target_type="archive", target_id=archive_id)
    return jsonify(ok=True)


def restore(db, p):
    if db.one("SELECT id FROM users WHERE LOWER(email) = %s OR LOWER(account) = %s", (p["email"].lower(), p["email"].lower())):
        raise IntegrityError("email in use")
    insert_row(db, "users", p, ["id", "role", "account", "name", "email", "password_hash", "must_change",
                                "access_quotation", "access_inventory", "access_saved", "access_clients", "access_settings",
                                "access_database_backup",
                                "session_version", "created_at", "updated_at"])