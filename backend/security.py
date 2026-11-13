"""Passwords, login tokens, access checks, activity log and small helpers shared by every route."""
import base64
import hashlib
import re
import json
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from functools import wraps

from cryptography.fernet import Fernet, InvalidToken
from flask import current_app, g, jsonify, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash

from db import get_db, iso, now_str

ACCESS_KEYS = ["quotation", "inventory", "saved", "clients", "settings"]
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
RESTRICTED_MESSAGE = "Your account is restricted to all access. Please contact an administrator."
# A quotation has two separate statuses:
#   status          Pending / Approved / Rejected / Sent, set by the system (approval decision and e-mailing).
#   delivery_status "" / Delivered / Cancelled, set only by the administrator in Edit Status.
STATUSES = ["Pending", "Approved", "Rejected", "Sent"]
DELIVERY_STATUSES = ("Delivered", "Cancelled")
SALE_STATUSES = ("Approved", "Sent")   # an ordered quotation counts as a sale unless its delivery status is Cancelled

# Activity -> the group it appears under in the Log page's filter.
CATEGORIES = {
    "Login": "Logins", "Logout": "Sign Outs",
    "Added Employee": "Registered", "Deleted Employee": "Employee Accounts", "Updated Access": "Employee Accounts",
    "Added Item Inventory": "Added Items", "Edited Item Inventory": "Edited Items", "Deleted Item Inventory": "Deleted Items",
    "Reordered Inventory": "Edited Items",
    "Added Supplier": "Suppliers", "Deleted Supplier": "Suppliers",
    "Quotation Created": "Added Quotations", "Quotation Updated": "Edited Quotations",
    "Deleted Saved Quotation": "Deleted Quotations", "Updated Quotation Status": "Quotation Status",
    "Requested Quotation Revision": "Quotation Status", "Quotation Emailed": "Sent Quotations",
    "Requested Approval": "Approvals", "Approved Quotation": "Approvals", "Rejected Quotation": "Approvals",
    "Added Client": "Clients", "Edited Client": "Clients", "Deleted Client": "Clients",
    "Saved Preset": "Presets", "Edited Preset": "Presets", "Deleted Preset": "Presets",
    "Restored from Archive": "Archive", "Permanently Deleted": "Archive", "Emptied Archive": "Archive",
    "Updated Profile": "Account & Settings", "Changed Password": "Account & Settings", "Reset Password": "Account & Settings",
    "Updated PDF Footer": "Account & Settings", "Downloaded Backup": "Account & Settings",
    "Opened Backup Email Draft": "Account & Settings", "Updated Session Timeout": "Account & Settings",
    "Downloaded Quotation": "Downloads", "Session Timed Out": "Sign Outs",
}
CATEGORY_LIST = sorted(set(CATEGORIES.values()))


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
        "account": row["account"], "mustChange": bool(row.get("must_change")),
        "access": {k: True for k in ACCESS_KEYS} if row["role"] == "admin" else access_of(row),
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
        "INSERT INTO activity_logs (user_id, employee, logged_at, activity, module, category, detail) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s)",
        (user["id"] if user else None, actor_name(user), now_str(), activity, module,
         CATEGORIES.get(activity, "Other"), detail))


def notify(kind, title, message="", link="", user_id=None):
    """A bell notification. user_id=None means "every administrator"."""
    get_db().run(
        "INSERT INTO notifications (user_id, kind, title, message, link, created_at) VALUES (%s, %s, %s, %s, %s, %s)",
        (user_id, kind, title[:160], message, link[:255], now_str()))


def notify_stock_staff(kind, title, message="", link=""):
    """Bell notification for every administrator plus each employee who may open Inventory."""
    notify(kind, title, message, link)
    for row in get_db().all("SELECT id FROM users WHERE role <> %s AND access_inventory = 1", ("admin",)):
        notify(kind, title, message, link, user_id=row["id"])


def session_timeout_minutes():
    """Idle minutes before a session is closed (0 = never). Set by the administrator in Settings."""
    row = get_db().one("SELECT setting_value AS v FROM app_settings WHERE setting_key = %s", ("session_timeout",))
    try:
        return max(0, int(row["v"])) if row else current_app.config["DEFAULT_SESSION_TIMEOUT"]
    except (TypeError, ValueError):
        return current_app.config["DEFAULT_SESSION_TIMEOUT"]


def _parse_utc(value):
    if isinstance(value, datetime):
        return value.replace(tzinfo=timezone.utc)
    return datetime.strptime(str(value)[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)


_timed_out = set()
MUST_CHANGE_OK = ("/api/auth/me", "/api/auth/logout", "/api/profile/password")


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

    # Idle sign-out. Background polling (X-Background) neither counts as activity nor extends the session.
    now = datetime.now(timezone.utc)
    timeout = session_timeout_minutes()
    if timeout and row.get("last_seen") and (now - _parse_utc(row["last_seen"])).total_seconds() > timeout * 60:
        mark = (row["id"], str(row["last_seen"]))
        if mark not in _timed_out:
            _timed_out.add(mark)
            log("Session Timed Out", "Administration", f"{row['name'] or row['email']} was signed out after {timeout} minute(s) idle.", user=row)
            get_db().commit()
        fail("You were signed out because the system was idle.", 401, idle=True)
    if not request.headers.get("X-Background"):
        if not row.get("last_seen") or (now - _parse_utc(row["last_seen"])).total_seconds() > 20:
            get_db().run("UPDATE users SET last_seen = %s WHERE id = %s", (now_str(), row["id"]))

    if row.get("must_change") and request.path not in MUST_CHANGE_OK:
        fail("Please choose a new password before continuing.", 403, mustChange=True)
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


class MailError(Exception):
    pass


def send_mail(to, subject, text, html=None, attachments=None):
    """Hands an e-mail to the PHP mailer (PHPMailer on XAMPP). attachments: [(filename, bytes, mime)].
    Returns "sent", or "console" when MAIL_ENABLED=false. Raises MailError when it can't be delivered."""
    cfg = current_app.config
    if not cfg["MAIL_ENABLED"]:
        names = ", ".join(a[0] for a in (attachments or []))
        print(f"\n[Colorways] E-mail to {to}\n  Subject: {subject}\n  {text}\n  Attachments: {names or 'none'}\n", flush=True)
        return "console"
    import base64
    payload = {"to": to, "subject": subject, "text": text, "html": html or "",
               "attachments": [{"filename": n, "mime": m, "content": base64.b64encode(c).decode()} for n, c, m in (attachments or [])]}
    req = urllib.request.Request(cfg["MAIL_URL"], data=json.dumps(payload).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "X-Mail-Secret": cfg["MAIL_SECRET"]})
    try:
        with urllib.request.urlopen(req, timeout=40) as resp:
            data = json.loads(resp.read().decode() or "{}")
    except urllib.error.HTTPError as exc:
        try:
            detail = json.loads(exc.read().decode()).get("error", "")
        except Exception:
            detail = ""
        raise MailError(detail or f"The mail service answered with an error ({exc.code}).") from exc
    except (urllib.error.URLError, OSError) as exc:
        raise MailError("Can't reach the PHP mail service. Make sure Apache is running in XAMPP and MAIL_URL in "
                        "backend/.env is right.") from exc
    if not data.get("ok"):
        raise MailError(data.get("error") or "The e-mail could not be sent.")
    return "sent"
