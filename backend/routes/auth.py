import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from flask import Blueprint, current_app, jsonify, request

from db import get_db, now_str
from security import (EMAIL_RE, RESTRICTED_MESSAGE, MailError, access_of, body, current_user, encrypt_password, fail,
                      hash_password, log, make_token, public_user, require, s, send_mail, session_timeout_minutes,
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

    get_db().run("UPDATE users SET last_seen = %s WHERE id = %s", (now_str(), user["id"]))
    log("Login", "Administration", f"{user['name'] or user['email']} signed in ({user['role']}).", user=user)
    return jsonify(token=make_token(user), user=public_user(user), settings=_settings())


def _settings():
    return {"sessionTimeout": session_timeout_minutes()}


@bp.get("/auth/me")
@require()
def me():
    return jsonify(user=public_user(current_user()), settings=_settings())


@bp.post("/auth/logout")
@require()
def logout():
    user = current_user()
    log("Logout", "Administration", f"{user['name'] or user['email']} signed out.")
    return jsonify(ok=True)


@bp.post("/auth/timeout")
@require()
def timed_out():
    """The browser closed an idle session; record it."""
    user = current_user()
    log("Session Timed Out", "Administration", f"{user['name'] or user['email']} was signed out after being idle.")
    return jsonify(ok=True)


# ---------------------------------------------------------------- forgot password

CODE_MINUTES = 10


def _code_hash(user_id, code):
    return hashlib.sha256(f"{current_app.config['SECRET_KEY']}:{user_id}:{code}".encode()).hexdigest()


@bp.post("/auth/forgot/send-code")
def send_code():
    email = s(request.get_json(silent=True) or {}, "email").lower()
    if not EMAIL_RE.match(email):
        fail("Enter a valid work email.")
    key = ("forgot", request.remote_addr)
    throttle_check(key)
    throttle_fail(key)  # every request counts toward the limit
    db = get_db()
    user = db.one("SELECT * FROM users WHERE LOWER(email) = %s", (email,))
    delivery = "email" if current_app.config["MAIL_ENABLED"] else "console"   # says nothing about the account
    if user:
        code = f"{secrets.randbelow(10 ** 6):06d}"
        expires = (datetime.now(timezone.utc) + timedelta(minutes=CODE_MINUTES)).strftime("%Y-%m-%d %H:%M:%S")
        db.run("UPDATE password_resets SET used = 1 WHERE user_id = %s", (user["id"],))
        db.run("INSERT INTO password_resets (user_id, code_hash, expires_at, created_at) VALUES (%s, %s, %s, %s)",
               (user["id"], _code_hash(user["id"], code), expires, now_str()))
        text = (f"Your verification code is {code}. It expires in {CODE_MINUTES} minutes.\n"
                "If you didn't ask for this, ignore this message.")
        html = (f"<p>Your Colorways verification code is</p><p style='font-size:28px;letter-spacing:4px'><b>{code}</b></p>"
                f"<p>It expires in {CODE_MINUTES} minutes. If you didn't ask for this, ignore this message.</p>")
        try:
            delivery = "email" if send_mail(user["email"], "Your Colorways verification code", text, html) == "sent" else "console"
        except MailError as exc:
            print(f"[Colorways] Could not e-mail the reset code ({exc}). The code is {code}", flush=True)
            delivery = "console"
    # Same answer whether or not the address has an account.
    return jsonify(ok=True, delivery=delivery)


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
    db.run("UPDATE users SET password_hash = %s, password_enc = %s, must_change = 0, updated_at = %s WHERE id = %s",
           (hash_password(password), enc, now_str(), user["id"]))
    db.run("UPDATE password_resets SET used = 1 WHERE user_id = %s", (user["id"],))
    log("Reset Password", "Administration", "Reset the password with an e-mailed code.", user=user)
    throttle_clear(("forgot", request.remote_addr))
    return jsonify(ok=True)


# ---------------------------------------------------------------- own profile / password

@bp.post("/profile/send-code")
@require()
def send_profile_code():
    """E-mails a 6-digit confirmation code to the address currently on the account."""
    me_row, db = current_user(), get_db()
    key = ("profile-code", me_row["id"])
    throttle_check(key)
    throttle_fail(key)  # every request counts toward the limit
    code = f"{secrets.randbelow(10 ** 6):06d}"
    expires = (datetime.now(timezone.utc) + timedelta(minutes=CODE_MINUTES)).strftime("%Y-%m-%d %H:%M:%S")
    db.run("UPDATE profile_codes SET used = 1 WHERE user_id = %s", (me_row["id"],))
    db.run("INSERT INTO profile_codes (user_id, code_hash, expires_at, created_at) VALUES (%s, %s, %s, %s)",
           (me_row["id"], _code_hash(me_row["id"], code), expires, now_str()))
    text = (f"Your confirmation code for changing your personal details is {code}. It expires in {CODE_MINUTES} minutes.\n"
            "If you didn't ask for this, someone may be using your account. Change your password.")
    html = (f"<p>Your Colorways confirmation code for changing your personal details is</p>"
            f"<p style='font-size:28px;letter-spacing:4px'><b>{code}</b></p>"
            f"<p>It expires in {CODE_MINUTES} minutes. If you didn't ask for this, someone may be using your account. Change your password.</p>")
    delivery = "email" if current_app.config["MAIL_ENABLED"] else "console"
    try:
        delivery = "email" if send_mail(me_row["email"], "Your Colorways confirmation code", text, html) == "sent" else "console"
    except MailError as exc:
        print(f"[Colorways] Could not e-mail the confirmation code ({exc}). The code is {code}", flush=True)
        delivery = "console"
    return jsonify(ok=True, delivery=delivery, sentTo=me_row["email"])


def _check_profile_code(db, user_id, code):
    bad = "That confirmation code is wrong or has expired. Request a new one."
    row = db.one("SELECT * FROM profile_codes WHERE user_id = %s AND used = 0 ORDER BY id DESC", (user_id,))
    if not row or str(row["expires_at"])[:19] < now_str() or row["attempts"] >= 5:
        fail(bad, 400)
    if row["code_hash"] != _code_hash(user_id, code):
        db.run("UPDATE profile_codes SET attempts = attempts + 1 WHERE id = %s", (row["id"],))
        db.commit()  # keep the attempt count even though this request ends in an error
        fail(bad, 400)
    db.run("UPDATE profile_codes SET used = 1 WHERE id = %s", (row["id"],))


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
    if name != me_row["name"] or email.lower() != me_row["email"].lower():
        # Changing personal details needs the code that was e-mailed to the current address.
        code = s(data, "code")
        if not code:
            fail("Enter the confirmation code we e-mailed you.", 400, codeRequired=True)
        _check_profile_code(db, me_row["id"], code)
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
    db.run("UPDATE users SET password_hash = %s, password_enc = %s, must_change = 0, updated_at = %s WHERE id = %s",
           (new_hash, enc, now_str(), me_row["id"]))
    log("Changed Password", "Administration", "Changed password.")
    row = db.one("SELECT * FROM users WHERE id = %s", (me_row["id"],))
    return jsonify(ok=True, token=make_token(row))   # the old token stops working, so hand back a fresh one