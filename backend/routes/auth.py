import hashlib
import hmac
import secrets
import threading
import time
import math
import unicodedata
from datetime import datetime, timedelta, timezone

from flask import Blueprint, current_app, g, jsonify, request

from db import get_db, now_str
from security import (EMAIL_RE, RESTRICTED_MESSAGE, MailError, access_of, body, current_user, fail,
                      email_login_otp_enabled, hash_password, log, make_token, person_name, public_user, require, s,
                      send_mail, session_timeout_minutes, login_throttle_check, login_throttle_clear, login_throttle_fail,
                      revoke_token, throttle_check, throttle_clear, throttle_fail, verify_password)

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
    login_throttle_check(key)

    user = _find_user(account)
    if not user or not verify_password(user["password_hash"], password):
        result = login_throttle_fail(key)
        if result["locked"]:
            minutes = result["retryAfter"] // 60
            fail(
                f"Too many failed attempts. Try again in {minutes} minute(s).",
                429,
                retryAfter=result["retryAfter"],
                attemptsRemaining=0,
            )
        fail(
            "Incorrect account or password.",
            401,
            attemptsRemaining=result["attemptsRemaining"],
        )
    login_throttle_clear(key)

    if user["role"] != "admin" and not any(access_of(user).values()):
        # Only reveal this once the password was right.
        fail(RESTRICTED_MESSAGE, 403, restricted=True)

    if email_login_otp_enabled():
        if _is_trusted_device(user["id"], data.get("trustedDevice")):
            return _complete_login(user)
        return _send_login_code(user)
    return _complete_login(user)


def _complete_login(user, trusted_device_token=None):
    get_db().run("UPDATE users SET last_seen = %s WHERE id = %s", (now_str(), user["id"]))
    log("Login", "Administration", f"{user['name'] or user['email']} signed in ({user['role']}).", user=user)
    response = {"token": make_token(user), "user": public_user(user), "settings": _settings()}
    if trusted_device_token:
        response["trustedDeviceToken"] = trusted_device_token
    return jsonify(response)


def _mask_email(email):
    local, separator, domain = email.partition("@")
    return f"{local[:1]}***{separator}{domain}"


def _is_trusted_device(user_id, token):
    if not isinstance(token, str) or not 40 <= len(token) <= 128:
        return False
    db = get_db()
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    row = db.one(
        "SELECT id FROM trusted_devices WHERE user_id = %s AND token_hash = %s AND expires_at > %s",
        (user_id, token_hash, now_str()),
    )
    if not row:
        return False
    db.run("UPDATE trusted_devices SET last_used_at = %s WHERE id = %s", (now_str(), row["id"]))
    return True


def _send_login_code(user):
    db = get_db()
    cooldown_key = ("login-code-send", user["id"])
    throttle_key = ("login-code", user["id"])
    throttle_check(throttle_key)
    _reserve_code_send(cooldown_key)
    throttle_fail(throttle_key)
    code = f"{secrets.randbelow(10 ** 6):06d}"
    expires = (datetime.now(timezone.utc) + timedelta(minutes=CODE_MINUTES)).strftime("%Y-%m-%d %H:%M:%S")
    db.run("UPDATE profile_codes SET used = 1 WHERE user_id = %s AND purpose = %s", (user["id"], "login"))
    db.run(
        "INSERT INTO profile_codes (user_id, purpose, code_hash, expires_at, created_at) "
        "VALUES (%s, %s, %s, %s, %s)",
        (user["id"], "login", _code_hash(user["id"], code), expires, now_str()),
    )
    warning = "If you didn't try to sign in, ignore this message and change your password."
    text = f"Your Colorways sign-in code is {code}. It expires in {CODE_MINUTES} minutes.\n{warning}"
    html = (
        "<p>Your Colorways sign-in code is</p>"
        f"<p style='font-size:28px;letter-spacing:4px'><b>{code}</b></p>"
        f"<p>It expires in {CODE_MINUTES} minutes. {warning}</p>"
    )
    try:
        send_mail(user["email"], "Your Colorways sign-in code", text, html, allow_console=False)
    except MailError:
        db.run("UPDATE profile_codes SET used = 1 WHERE user_id = %s AND purpose = %s", (user["id"], "login"))
        _release_code_send(cooldown_key)
        current_app.logger.error("Could not e-mail a sign-in verification code.")
        fail("Could not send the sign-in code. Please try again later.", 502)
    return jsonify(codeRequired=True, sentTo=_mask_email(user["email"]), expiresIn=CODE_MINUTES * 60,
                   resendAfter=CODE_RESEND_SECONDS)


@bp.post("/auth/login/verify")
def verify_login():
    data = body()
    account, code = s(data, "account", 190, True, "an account"), s(data, "code")
    user = _find_user(account)
    if not user:
        fail("That code is wrong or has expired. Sign in again to request a new one.", 400)
    if user["role"] != "admin" and not any(access_of(user).values()):
        fail(RESTRICTED_MESSAGE, 403, restricted=True)
    db = get_db()
    _check_profile_code(db, user["id"], code, "login")
    user = db.one("SELECT * FROM users WHERE id = %s", (user["id"],))
    trusted_device_token = None
    if data.get("rememberDevice") is True and email_login_otp_enabled():
        trusted_device_token = secrets.token_urlsafe(32)
        expires = (datetime.now(timezone.utc) + timedelta(days=7)).strftime("%Y-%m-%d %H:%M:%S")
        db.run(
            "INSERT INTO trusted_devices (user_id, token_hash, expires_at, created_at, last_used_at) "
            "VALUES (%s, %s, %s, %s, %s)",
            (user["id"], hashlib.sha256(trusted_device_token.encode()).hexdigest(), expires, now_str(), now_str()),
        )
    throttle_clear(("login-code", user["id"]))
    return _complete_login(user, trusted_device_token)


def _settings():
    return {"sessionTimeout": session_timeout_minutes(), "emailLoginOtp": email_login_otp_enabled()}


@bp.get("/auth/me")
@require()
def me():
    return jsonify(user=public_user(current_user()), settings=_settings())


@bp.post("/auth/logout")
@require()
def logout():
    user = current_user()
    revoke_token(g.auth_token_data)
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
CODE_RESEND_SECONDS = 60
_code_send_until = {}
_code_send_lock = threading.Lock()


def _reserve_code_send(key):
    now = time.monotonic()
    with _code_send_lock:
        until = _code_send_until.get(key, 0)
        if until > now:
            fail("Please wait before requesting another code.", 429,
                 retryAfter=max(1, math.ceil(until - now)))
        _code_send_until[key] = now + CODE_RESEND_SECONDS


def _release_code_send(key):
    with _code_send_lock:
        _code_send_until.pop(key, None)


def _code_hash(user_id, code):
    return hashlib.sha256(f"{current_app.config['SECRET_KEY']}:{user_id}:{code}".encode()).hexdigest()


@bp.post("/auth/forgot/send-code")
def send_code():
    email = s(request.get_json(silent=True) or {}, "email").lower()
    if not EMAIL_RE.match(email):
        fail("Enter a valid work email.")
    key = ("forgot", request.remote_addr)
    throttle_check(key)
    _reserve_code_send(("forgot-code", request.remote_addr))
    throttle_fail(key)  # every request counts toward the limit
    db = get_db()
    user = db.one("SELECT * FROM users WHERE LOWER(email) = %s", (email,))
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
            send_mail(user["email"], "Your Colorways verification code", text, html, allow_console=False)
        except MailError:
            # Keep the response identical for known and unknown addresses.
            current_app.logger.error("Could not e-mail a password reset verification code.")
    # Same answer whether or not the address has an account.
    return jsonify(ok=True)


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
    if not hmac.compare_digest(row["code_hash"], _code_hash(user["id"], code)):
        db.run("UPDATE password_resets SET attempts = attempts + 1 WHERE id = %s", (row["id"],))
        db.commit()  # keep the attempt count even though this request ends in an error
        fail(bad, 400)

    db.run("UPDATE users SET password_hash = %s, must_change = 0, updated_at = %s WHERE id = %s",
           (hash_password(password), now_str(), user["id"]))
    db.run("UPDATE password_resets SET used = 1 WHERE user_id = %s", (user["id"],))
    db.run("DELETE FROM trusted_devices WHERE user_id = %s", (user["id"],))
    log("Reset Password", "Administration", "Reset the password with an e-mailed code.", user=user)
    throttle_clear(("forgot", request.remote_addr))
    return jsonify(ok=True)


# ---------------------------------------------------------------- own profile / password

@bp.post("/profile/send-code")
@require()
def send_profile_code():
    """E-mails a 6-digit confirmation code for changing personal details."""
    return _send_confirmation_code(current_user(), "profile")


@bp.post("/profile/password/send-code")
@require()
def send_password_code():
    """E-mails a 6-digit confirmation code for changing the password."""
    return _send_confirmation_code(current_user(), "password")


def _send_confirmation_code(me_row, purpose):
    db = get_db()
    throttle_key = ("profile-code", me_row["id"])
    cooldown_key = ("profile-code-send", me_row["id"], purpose)
    throttle_check(throttle_key)
    _reserve_code_send(cooldown_key)
    throttle_fail(throttle_key)  # every request counts toward the limit
    code = f"{secrets.randbelow(10 ** 6):06d}"
    expires = (datetime.now(timezone.utc) + timedelta(minutes=CODE_MINUTES)).strftime("%Y-%m-%d %H:%M:%S")
    db.run("UPDATE profile_codes SET used = 1 WHERE user_id = %s AND purpose = %s",
           (me_row["id"], purpose))
    db.run("INSERT INTO profile_codes (user_id, purpose, code_hash, expires_at, created_at) VALUES (%s, %s, %s, %s, %s)",
           (me_row["id"], purpose, _code_hash(me_row["id"], code), expires, now_str()))
    label = "personal details" if purpose == "profile" else "password"
    warning = "If you didn't ask for this, someone may be using your account."
    if purpose == "profile":
        warning += " Change your password."
    text = (f"Your confirmation code for changing your {label} is {code}. It expires in {CODE_MINUTES} minutes.\n"
            f"{warning}")
    html = (f"<p>Your Colorways confirmation code for changing your {label} is</p>"
            f"<p style='font-size:28px;letter-spacing:4px'><b>{code}</b></p>"
            f"<p>It expires in {CODE_MINUTES} minutes. {warning}</p>")
    try:
        send_mail(me_row["email"], "Your Colorways confirmation code", text, html, allow_console=False)
    except MailError:
        _release_code_send(cooldown_key)
        current_app.logger.error("Could not e-mail an account confirmation code.")
        fail("Could not send the confirmation code. Please try again later.", 502)
    return jsonify(ok=True, sentTo=me_row["email"])


def _check_profile_code(db, user_id, code, purpose):
    bad = "That confirmation code is wrong or has expired. Request a new one."
    row = db.one(
        "SELECT * FROM profile_codes WHERE user_id = %s AND purpose = %s AND used = 0 ORDER BY id DESC",
        (user_id, purpose),
    )
    if not row or str(row["expires_at"])[:19] < now_str() or row["attempts"] >= 5:
        fail(bad, 400)
    if not hmac.compare_digest(row["code_hash"], _code_hash(user_id, code)):
        db.run("UPDATE profile_codes SET attempts = attempts + 1 WHERE id = %s", (row["id"],))
        db.commit()  # keep the attempt count even though this request ends in an error
        fail(bad, 400)
    db.run("UPDATE profile_codes SET used = 1 WHERE id = %s", (row["id"],))


@bp.put("/profile")
@require()
def update_profile():
    data, me_row = body(), current_user()
    name, email = person_name(data, "name", 120, "your name"), s(data, "email", 190, True, "an email address")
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
        _check_profile_code(db, me_row["id"], code, "profile")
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
    if me_row.get("must_change"):
        categories = [unicodedata.category(char) for char in new]
        if "Lu" not in categories:
            fail("Include at least one uppercase letter.")
        if "Nd" not in categories:
            fail("Include at least one number.")
        if not any(category[0] in ("P", "S") for category in categories):
            fail("Include at least one special symbol.")
    db = get_db()
    if not me_row.get("must_change"):
        code = s(data, "code")
        if not code:
            fail("Enter the confirmation code we e-mailed you.", 400, codeRequired=True)
        _check_profile_code(db, me_row["id"], code, "password")
    new_hash = hash_password(new)
    db.run("UPDATE users SET password_hash = %s, must_change = 0, updated_at = %s WHERE id = %s",
           (new_hash, now_str(), me_row["id"]))
    db.run("DELETE FROM trusted_devices WHERE user_id = %s", (me_row["id"],))
    log("Changed Password", "Administration", "Changed password.")
    row = db.one("SELECT * FROM users WHERE id = %s", (me_row["id"],))
    return jsonify(ok=True, token=make_token(row))   # the old token stops working, so hand back a fresh one
