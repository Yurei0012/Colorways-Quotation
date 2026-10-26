"""Passwords, login tokens, access checks, activity log and small helpers shared by every route."""
import base64
import hashlib
import re
import smtplib
import time
from email.message import EmailMessage
from functools import wraps

from cryptography.fernet import Fernet, InvalidToken
from flask import current_app, g, jsonify, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash

from db import get_db, now_str

ACCESS_KEYS = ["quotation", "inventory", "saved", "clients", "settings"]
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
RESTRICTED_MESSAGE = "Your account is restricted to all access. Please contact an administrator."


class ApiError(Exception):
    def __init__(self, message, status=400, **extra):
        super().__init__(message)
        self.message, self.status, self.extra = message, status, extra


def fail(message, status=400, **extra):
    raise ApiError(message, status, **extra)


# ---------------------------------------------------------------- passwords

def hash_password(password):
    return generate_password_hash(password)


def verify_password(stored_hash, password):
    return bool(stored_hash) and check_password_hash(stored_hash, password)


def _fernet():
    key = hashlib.sha256(("pw-reveal:" + current_app.config["SECRET_KEY"]).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def encrypt_password(password):
    """Employees' passwords can be shown to the administrator, so a reversible (encrypted) copy is kept
    next to the one-way hash that is used for signing in."""
    return _fernet().encrypt(password.encode()).decode()


def decrypt_password(token):
    try:
        return _fernet().decrypt(token.encode()).decode()
    except (InvalidToken, AttributeError):
        return None


# ---------------------------------------------------------------- tokens

def _serializer():
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="colorways-session")


def _fingerprint(password_hash):
    return hashlib.sha256(password_hash.encode()).hexdigest()[:10]


def make_token(user_row):
    return _serializer().dumps({"uid": user_row["id"], "pv": _fingerprint(user_row["password_hash"])})


def read_token(token):
    try:
        return _serializer().loads(token, max_age=current_app.config["TOKEN_MAX_AGE"])
    except (BadSignature, SignatureExpired):
        return None


# ---------------------------------------------------------------- login throttling (per process)

_failures = {}
MAX_FAILS, LOCK_SECONDS = 5, 300


def throttle_check(key):
    entry = _failures.get(key)
    if entry and entry[0] >= MAX_FAILS and time.time() < entry[1]:
        fail("Too many failed attempts. Try again in a few minutes.", 429)


def throttle_fail(key):
    count, until = _failures.get(key, (0, 0))
    if time.time() >= until:
        count = 0
    _failures[key] = (count + 1, time.time() + LOCK_SECONDS)


def throttle_clear(key):
    _failures.pop(key, None)


# ---------------------------------------------------------------- users

def access_of(row):
    return {key: bool(row[f"access_{key}"]) for key in ACCESS_KEYS}


def public_user(row):
    return {
        "id": str(row["id"]), "role": row["role"], "name": row["name"], "email": row["email"],
        "account": row["account"], "access": {k: True for k in ACCESS_KEYS} if row["role"] == "admin" else access_of(row),
    }


def current_user():
    return g.get("user")


def actor_name(user=None):
    user = user or current_user()
    if not user:
        return "System"
    return user["name"] or user["email"] or ("Admin" if user["role"] == "admin" else "Employee")


def log(activity, module, detail="", user=None):
    user = user or current_user()
    get_db().run(
        "INSERT INTO activity_logs (user_id, employee, logged_at, activity, module, detail) VALUES (%s, %s, %s, %s, %s, %s)",
        (user["id"] if user else None, actor_name(user), now_str(), activity, module, detail))


def authenticate_request():
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        fail("Please sign in.", 401)
    data = read_token(header[7:].strip())
    if not data:
        fail("Your session has expired. Please sign in again.", 401)
    row = get_db().one("SELECT * FROM users WHERE id = %s", (data.get("uid"),))
    if not row or _fingerprint(row["password_hash"]) != data.get("pv"):
        fail("Please sign in again.", 401)
    if row["role"] != "admin" and not any(row[f"access_{k}"] for k in ACCESS_KEYS):
        fail(RESTRICTED_MESSAGE, 403, restricted=True)
    g.user = row
    return row


def has_access(row, *keys):
    return row["role"] == "admin" or any(row[f"access_{k}"] for k in keys)


def require(*keys, admin=False):
    """Route guard. No arguments: any signed-in account. keys: needs ANY of those workspace accesses
    (an administrator always passes). admin=True: administrator only."""
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            row = authenticate_request()
            if admin and row["role"] != "admin":
                fail("Only the administrator can do that.", 403)
            if keys and not has_access(row, *keys):
                fail("You don't have access to do that.", 403)
            return fn(*args, **kwargs)
        return wrapper
    return decorator


# ---------------------------------------------------------------- request helpers

def body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        fail("Send the data as a JSON object.")
    return data


def s(data, key, limit=None, required=False, label=None):
    value = data.get(key)
    value = "" if value is None else str(value).strip()
    label = label or key
    if required and not value:
        fail(f"Enter {label}.")
    if limit and len(value) > limit:
        fail(f"{label[:1].upper() + label[1:]} must be {limit} characters or fewer.")
    return value


def to_int(value, label, minimum=0, maximum=10 ** 9):
    try:
        number = float(value)
    except (TypeError, ValueError):
        fail(f"{label} must be a number.")
    if number != int(number) or number < minimum or number > maximum:
        fail(f"{label} must be a whole number from {minimum} to {maximum}.")
    return int(number)


def to_money(value, label, maximum=10 ** 9):
    from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError):
        fail(f"{label} must be a number.")
    if not number.is_finite() or number < 0 or number > maximum:
        fail(f"{label} must be 0 or more.")
    return number.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def valid_id(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        fail("Not found.", 404)


def send_email(to, subject, text):
    """Sends through SMTP when configured. Returns True if sent, False if it was printed to the console."""
    cfg = current_app.config
    if not cfg["SMTP_HOST"]:
        print(f"\n[Colorways] E-mail to {to}\n  Subject: {subject}\n  {text}\n", flush=True)
        return False
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = cfg["SMTP_FROM"], to, subject
    msg.set_content(text)
    with smtplib.SMTP(cfg["SMTP_HOST"], cfg["SMTP_PORT"], timeout=15) as smtp:
        smtp.starttls()
        if cfg["SMTP_USER"]:
            smtp.login(cfg["SMTP_USER"], cfg["SMTP_PASSWORD"])
        smtp.send_message(msg)
    return True
