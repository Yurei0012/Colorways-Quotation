import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from flask import Blueprint, jsonify, request

from db import get_db, now_str
from security import (EMAIL_RE, RESTRICTED_MESSAGE, access_of, authenticate_request, body, current_user, decrypt_password,
                      encrypt_password, fail, hash_password, log, make_token, public_user, require, s, send_email,
                      throttle_check, throttle_clear, throttle_fail, verify_password)

bp = Blueprint("auth", __name__, url_prefix="/api")


def _find_user(identifier):
    key = identifier.strip().lower()
    return get_db().one("SELECT * FROM users WHERE LOWER(account) = %s OR LOWER(email) = %s", (key, key))


@bp.post("/auth/login")
def login():
    data = body()
    account, password = s(data, "account"), str(data.get("password") or "")
    if not account or not password:
        fail("Please enter your account and password.")
    key = (request.remote_addr, account.lower())
    throttle_check(key)

    user = _find_user(account)
    if not user or not verify_password(user["password_hash"], password):
        throttle_fail(key)
        fail("Incorrect account or password.", 401)
    throttle_clear(key)

    if user["role"] != "admin" and not any(access_of(user).values()):
        # Only reveal this once the password was right.
        fail(RESTRICTED_MESSAGE, 403, restricted=True)

    log("Login", "Administration", "Signed in to the workspace.", user=user)
    return jsonify(token=make_token(user), user=public_user(user))


@bp.get("/auth/me")
@require()
def me():
    return jsonify(user=public_user(current_user()))


@bp.post("/auth/logout")
@require()
def logout():
    log("Logout", "Administration", "Signed out of the workspace.")
    return jsonify(ok=True)


# ---------------------------------------------------------------- forgot password

CODE_MINUTES = 10


def _code_hash(user_id, code):
    from flask import current_app
    return hashlib.sha256(f"{current_app.config['SECRET_KEY']}:{user_id}:{code}".encode()).hexdigest()


@bp.post("/auth/forgot/send-code")
def send_code():
    from flask import current_app
    email = s(request.get_json(silent=True) or {}, "email").lower()
    if not EMAIL_RE.match(email):
        fail("Enter a valid work email.")
    key = ("forgot", request.remote_addr)
    throttle_check(key)
    throttle_fail(key)  # every request counts toward the limit
    db = get_db()
    user = db.one("SELECT * FROM users WHERE LOWER(email) = %s", (email,))
    if user:
        code = f"{secrets.randbelow(10 ** 6):06d}"
        expires = (datetime.now(timezone.utc) + timedelta(minutes=CODE_MINUTES)).strftime("%Y-%m-%d %H:%M:%S")
        db.run("UPDATE password_resets SET used = 1 WHERE user_id = %s", (user["id"],))
        db.run("INSERT INTO password_resets (user_id, code_hash, expires_at, created_at) VALUES (%s, %s, %s, %s)",
               (user["id"], _code_hash(user["id"], code), expires, now_str()))
        try:
            send_email(user["email"], "Your Colorways verification code",
                       f"Your verification code is {code}. It expires in {CODE_MINUTES} minutes.\n"
                       "If you didn't ask for this, ignore this message.")
        except Exception as exc:
            print("[Colorways] Could not send e-mail:", exc, flush=True)
            fail("The e-mail could not be sent. Check the SMTP settings in backend/.env.", 502)
    # Same answer whether or not the address has an account.
    return jsonify(ok=True, delivery="email" if current_app.config["SMTP_HOST"] else "console")


@bp.post("/auth/forgot/reset")
def reset_password():
    data = body()
    email, code, password = s(data, "email").lower(), s(data, "code"), str(data.get("password") or "")
    if len(password) < 8:
        fail("Use at least 8 characters.")
    db = get_db()
    user = db.one("SELECT * FROM users WHERE LOWER(email) = %s", (email,))
    bad = "That code is wrong or has expired. Request a new one."
    if not user:
        fail(bad, 400)
    row = db.one("SELECT * FROM password_resets WHERE user_id = %s AND used = 0 ORDER BY id DESC", (user["id"],))
    if not row or str(row["expires_at"])[:19] < now_str() or row["attempts"] >= 5:
        fail(bad, 400)
    if row["code_hash"] != _code_hash(user["id"], code):
        db.run("UPDATE password_resets SET attempts = attempts + 1 WHERE id = %s", (row["id"],))
        db.commit()  # keep the attempt count even though this request ends in an error
        fail(bad, 400)

    enc = encrypt_password(password) if user["role"] != "admin" else None
    db.run("UPDATE users SET password_hash = %s, password_enc = %s, updated_at = %s WHERE id = %s",
           (hash_password(password), enc, now_str(), user["id"]))
    db.run("UPDATE password_resets SET used = 1 WHERE user_id = %s", (user["id"],))
    log("Reset Password", "Administration", "Reset the password with an e-mailed code.", user=user)
    throttle_clear(("forgot", request.remote_addr))
    return jsonify(ok=True)


# ---------------------------------------------------------------- own profile / password

@bp.put("/profile")
@require()
def update_profile():
    data, me_row = body(), current_user()
    name, email = s(data, "name", 120, True, "your name"), s(data, "email", 190, True, "an email address")
    if not EMAIL_RE.match(email):
        fail("Enter a valid email address.")
    db = get_db()
    clash = db.one("SELECT id FROM users WHERE id <> %s AND (LOWER(email) = %s OR LOWER(account) = %s)",
                   (me_row["id"], email.lower(), email.lower()))
    if clash:
        fail("That email is already used by another account.", 409)
    # An employee signs in with their email, so the account name follows it. The admin keeps "Admin".
    account = me_row["account"] if me_row["role"] == "admin" else email
    db.run("UPDATE users SET name = %s, email = %s, account = %s, updated_at = %s WHERE id = %s",
           (name, email, account, now_str(), me_row["id"]))
    log("Updated Profile", "Administration",
        "Updated name and sign-in email." if email.lower() != me_row["email"].lower() else "Updated name.")
    return jsonify(user=public_user(db.one("SELECT * FROM users WHERE id = %s", (me_row["id"],))))


@bp.post("/profile/password")
@require()
def change_password():
    data, me_row = body(), current_user()
    current, new = str(data.get("current") or ""), str(data.get("password") or "")
    if not verify_password(me_row["password_hash"], current):
        fail("That isn't your current password.", 400)
    if len(new) < 8:
        fail("Use at least 8 characters.")
    if new == current:
        fail("Choose a different password from the current one.")
    db = get_db()
    enc = encrypt_password(new) if me_row["role"] != "admin" else None
    new_hash = hash_password(new)
    db.run("UPDATE users SET password_hash = %s, password_enc = %s, updated_at = %s WHERE id = %s",
           (new_hash, enc, now_str(), me_row["id"]))
    log("Changed Password", "Administration", "Changed password.")
    row = db.one("SELECT * FROM users WHERE id = %s", (me_row["id"],))
    return jsonify(ok=True, token=make_token(row))   # the old token stops working, so hand back a fresh one
