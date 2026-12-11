"""Passwords, login tokens, access checks, activity log and small helpers shared by every route."""
import base64
import hashlib
import secrets
import re
import json
import math
import time
import urllib.error
import urllib.request
import unicodedata
from urllib.parse import urlencode
from datetime import datetime, timezone
from functools import wraps

from flask import current_app, g, jsonify, request
from itsdangerous import BadData, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash

from db import IntegrityError, get_db, iso, now_str

ACCESS_KEYS = ["quotation", "inventory", "saved", "clients", "settings"]
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
TOKEN_JTI_RE = re.compile(r"^[A-Za-z0-9_-]{32}$")
TOKEN_FINGERPRINT_RE = re.compile(r"^[a-f0-9]{10}$")
IDEMPOTENCY_KEY_RE = re.compile(r"^[A-Za-z0-9._:-]{8,128}$")
RESTRICTED_MESSAGE = "Your account is restricted to all access. Please contact an administrator."
STATUSES = ["Pending", "Ordered", "Sent", "Cancelled"]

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


# ---------------------------------------------------------------- tokens

def _serializer():
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="colorways-session")


def _fingerprint(password_hash):
    return hashlib.sha256(password_hash.encode()).hexdigest()[:10]


def make_token(user_row):
    return _serializer().dumps({
        "uid": user_row["id"],
        "pv": _fingerprint(user_row["password_hash"]),
        "jti": secrets.token_urlsafe(24),
        "exp": int(time.time()) + current_app.config["TOKEN_MAX_AGE"],
        "sv": user_row["session_version"],
    })


def _valid_token_data(data):
    if not isinstance(data, dict):
        return False
    user_id, token_id = data.get("uid"), data.get("jti")
    expiry, fingerprint, session_version = data.get("exp"), data.get("pv"), data.get("sv")
    now = int(time.time())
    return (
        type(user_id) is int and user_id > 0
        and isinstance(token_id, str) and TOKEN_JTI_RE.fullmatch(token_id) is not None
        and type(expiry) is int and now < expiry <= now + current_app.config["TOKEN_MAX_AGE"]
        and isinstance(fingerprint, str) and TOKEN_FINGERPRINT_RE.fullmatch(fingerprint) is not None
        and type(session_version) is int and session_version >= 0
    )


def read_token(token):
    try:
        data = _serializer().loads(token, max_age=current_app.config["TOKEN_MAX_AGE"])
        return data if _valid_token_data(data) else None
    except BadData:
        return None


def revoke_token(token_data):
    if not _valid_token_data(token_data):
        fail("Your session has expired. Please sign in again.", 401)
    db = get_db()
    db.run("DELETE FROM revoked_tokens WHERE expires_at <= %s", (now_str(),))
    expires_at = datetime.fromtimestamp(token_data["exp"], timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    db.run(
        "INSERT INTO revoked_tokens (token_id, expires_at, revoked_at) VALUES (%s, %s, %s)",
        (token_data["jti"], expires_at, now_str()),
    )


# ---------------------------------------------------------------- login throttling (per process)

_failures = {}
MAX_FAILS, LOCK_SECONDS = 5, 300
LOGIN_ATTEMPTS_PER_LOCK = 3
LOGIN_LOCK_SECONDS = (300, 600, 1800)
_login_failures = {}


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


def login_throttle_check(key):
    entry = _login_failures.get(key)
    if not entry:
        return
    count, until, tier = entry
    now = time.time()
    if now < until:
        remaining = max(1, math.ceil(until - now))
        fail(
            f"Too many failed attempts. Try again in {remaining // 60 + (1 if remaining % 60 else 0)} minute(s).",
            429,
            retryAfter=remaining,
        )
    if count == 0 and now >= until:
        _login_failures[key] = (0, 0, tier)


def login_throttle_fail(key):
    now = time.time()
    count, until, tier = _login_failures.get(key, (0, 0, 0))
    if until and now >= until:
        count, until = 0, 0

    count += 1
    if count >= LOGIN_ATTEMPTS_PER_LOCK:
        tier = min(tier + 1, len(LOGIN_LOCK_SECONDS))
        seconds = LOGIN_LOCK_SECONDS[tier - 1]
        _login_failures[key] = (0, now + seconds, tier)
        return {"locked": True, "retryAfter": seconds, "attemptsRemaining": 0}

    _login_failures[key] = (count, until, tier)
    return {
        "locked": False,
        "attemptsRemaining": LOGIN_ATTEMPTS_PER_LOCK - count,
    }


def login_throttle_clear(key):
    _login_failures.pop(key, None)


# ---------------------------------------------------------------- users

def access_of(row):
    return {
        **{key: bool(row[f"access_{key}"]) for key in ACCESS_KEYS},
        "databaseBackup": bool(row.get("access_database_backup")) and bool(row["access_settings"]),
    }


def public_user(row):
    access = access_of(row)
    if row["role"] == "admin":
        access = {key: True for key in ACCESS_KEYS}
        access["databaseBackup"] = True
    return {
        "id": str(row["id"]), "role": row["role"], "name": row["name"], "email": row["email"],
        "account": row["account"], "mustChange": bool(row.get("must_change")),
        "access": access,
    }


def current_user():
    return g.get("user")


def actor_name(user=None):
    user = user or current_user()
    if not user:
        return "System"
    return user["name"] or user["email"] or ("Admin" if user["role"] == "admin" else "Employee")


def log(activity, module, detail="", user=None, affected_type="", affected_id="", previous=None,
        updated=None, outcome="success", request_id=""):
    user = user or current_user()
    request_id = request_id or (g.auth_token_data.get("jti", "") if g.get("auth_token_data") else "")
    previous_values = json.dumps(previous, sort_keys=True, default=str) if previous is not None else None
    updated_values = json.dumps(updated, sort_keys=True, default=str) if updated is not None else None
    get_db().run(
        "INSERT INTO activity_logs (user_id, employee, logged_at, activity, module, category, detail, "
        "affected_type, affected_id, previous_values, updated_values, outcome, request_id) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
        (user["id"] if user else None, actor_name(user), now_str(), activity, module,
         CATEGORIES.get(activity, "Other"), detail, str(affected_type), str(affected_id),
         previous_values, updated_values, str(outcome), str(request_id)))


def begin_idempotency(db, payload):
    """Reserve an idempotency key and replay an existing completed response."""
    key = request.headers.get("X-Idempotency-Key", "").strip()
    if not key:
        return None
    if not IDEMPOTENCY_KEY_RE.fullmatch(key):
        fail("Use an idempotency key containing 8 to 128 letters, digits, dots, underscores, colons or hyphens.")
    user = current_user()
    request_hash = hashlib.sha256(json.dumps(
        payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str
    ).encode("utf-8")).hexdigest()
    row = db.one(
        "SELECT * FROM idempotency_records WHERE user_id = %s AND idempotency_key = %s",
        (user["id"], key),
    )
    if row:
        same = (row["request_hash"] == request_hash and row["method"] == request.method
                and row["path"] == request.path)
        if not same:
            fail("This idempotency key was already used for a different request.", 409)
        if not row["response_status"]:
            fail("This request is already being processed.", 409)
        try:
            body = json.loads(row["response_body"] or "null")
        except (TypeError, ValueError):
            fail("The stored idempotency response is invalid.", 500)
        return {"status": int(row["response_status"]), "body": body}
    try:
        record_id = db.run(
            "INSERT INTO idempotency_records (user_id, idempotency_key, method, path, request_hash, "
            "response_status, response_body, created_at) VALUES (%s, %s, %s, %s, %s, 0, NULL, %s)",
            (user["id"], key, request.method, request.path, request_hash, now_str()),
        )
    except IntegrityError:
        fail("This idempotency key was already used for a different request.", 409)
    g.idempotency_record_id = record_id
    return None


def complete_idempotency(db, status, body):
    record_id = g.pop("idempotency_record_id", None)
    if record_id is None or status >= 400:
        return
    db.run(
        "UPDATE idempotency_records SET response_status = %s, response_body = %s "
        "WHERE id = %s AND response_status = 0",
        (status, json.dumps(body, ensure_ascii=False, default=str), record_id),
    )


def notify(kind, title, message="", link="", user_id=None, target_type="", target_id=None):
    """A bell notification. user_id=None means "every administrator"."""
    if link and target_type and target_id is not None:
        separator = "&" if "?" in link else "?"
        link = f"{link}{separator}{urlencode({'highlightType': target_type, 'highlightId': target_id})}"
    get_db().run(
        "INSERT INTO notifications (user_id, kind, title, message, link, created_at) VALUES (%s, %s, %s, %s, %s, %s)",
        (user_id, kind, title[:160], message, link[:255], now_str()))


def refresh_inventory_alerts():
    db = get_db()
    items = db.all("SELECT id, name, sku, stock, threshold, uom, stock_alert_state FROM inventory_items")
    employees = db.all(
        "SELECT id FROM users WHERE role = %s AND access_inventory = %s", ("employee", 1))

    for item in items:
        stock = int(item["stock"])
        threshold = int(item["threshold"])
        previous = item["stock_alert_state"]
        current = "out" if stock <= 0 else "low" if stock <= threshold else "normal"
        if current == previous:
            continue
        changed = db.run(
            "UPDATE inventory_items SET stock_alert_state = %s "
            "WHERE id = %s AND stock_alert_state = %s AND stock = %s AND threshold = %s",
            (current, item["id"], previous, stock, threshold))
        if changed != 1 or current == "normal":
            continue

        title = f"{'Out of stock' if current == 'out' else 'Low stock'}: {item['name']}"
        message = f"SKU {item['sku']}: {stock} {item['uom']} remaining (alert threshold: {threshold})."
        notify("inventory", title, message, "inventory.php", target_type="inventory", target_id=item["id"])
        for employee in employees:
            notify("inventory", title, message, "inventory.php", user_id=employee["id"],
                   target_type="inventory", target_id=item["id"])


def session_timeout_minutes():
    """Idle minutes before a session is closed (0 = never). Set by the administrator in Settings."""
    row = get_db().one("SELECT setting_value AS v FROM app_settings WHERE setting_key = %s", ("session_timeout",))
    try:
        return max(0, int(row["v"])) if row else current_app.config["DEFAULT_SESSION_TIMEOUT"]
    except (TypeError, ValueError):
        return current_app.config["DEFAULT_SESSION_TIMEOUT"]


def email_login_otp_enabled():
    row = get_db().one("SELECT setting_value AS v FROM app_settings WHERE setting_key = %s", ("email_login_otp",))
    if not row:
        return True
    return str(row["v"]).strip().lower() not in ("0", "false", "off", "no")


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
    if get_db().one(
        "SELECT token_id FROM revoked_tokens WHERE token_id = %s AND expires_at > %s",
        (data["jti"], now_str()),
    ):
        fail("Your session has expired. Please sign in again.", 401)
    row = get_db().one("SELECT * FROM users WHERE id = %s", (data.get("uid"),))
    if not row or _fingerprint(row["password_hash"]) != data.get("pv"):
        fail("Please sign in again.", 401)
    if row["session_version"] != data["sv"]:
        fail("Your session has expired. Please sign in again.", 401)
    g.auth_token_data = data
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
    if row["role"] == "admin":
        return True
    return any(
        (bool(row.get("access_database_backup")) and bool(row["access_settings"]))
        if key == "database_backup" else bool(row[f"access_{key}"])
        for key in keys
    )


def require(*keys, admin=False):
    """Route guard. No arguments: any signed-in account. keys: needs ANY matching access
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


def person_name(data, key, limit, label):
    value = " ".join(s(data, key, limit, True, label).split())
    allowed_punctuation = " ,.'’‘-‐‑‒–—"
    if not any(char.isalpha() for char in value) or any(
        not (char.isalpha() or unicodedata.category(char).startswith("M") or char in allowed_punctuation)
        for char in value
    ):
        fail("Use letters, spaces, commas, apostrophes, periods, and hyphens only.")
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


def send_mail(to, subject, text, html=None, attachments=None, allow_console=True):
    """Hands an e-mail to the PHP mailer (PHPMailer on XAMPP). attachments: [(filename, bytes, mime)].
    Returns "sent", or "console" when MAIL_ENABLED=false and console fallback is allowed.
    Raises MailError when it can't be delivered or console fallback is disabled."""
    cfg = current_app.config
    if not cfg["MAIL_ENABLED"]:
        if not allow_console:
            raise MailError("E-mail delivery is unavailable.")
        names = ", ".join(a[0] for a in (attachments or []))
        safe_text = re.sub(r"(?i)(temporary password:\s*)\S+", r"\1[REDACTED]", text)
        safe_text = re.sub(r"\b\d{6}\b", "[REDACTED]", safe_text)
        print(f"\n[Colorways] E-mail to {to}\n  Subject: {subject}\n  {safe_text}\n  Attachments: {names or 'none'}\n", flush=True)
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
