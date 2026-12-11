"""Tests for the PHP-mailer hand-off, idle sign-out, supplier safety and notifications."""
import base64, json, os, sys, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))
from app import create_app
from auth_flow import call_with_login

received, mode = [], {"fail": False}

class Mock(BaseHTTPRequestHandler):
    def do_POST(self):
        payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        received.append((self.headers.get("X-Mail-Secret"), payload))
        code, out = (500, {"ok": False, "error": "SMTP connect() failed."}) if mode["fail"] else (200, {"ok": True})
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(json.dumps(out).encode())
    def log_message(self, *a): pass

srv = HTTPServer(("127.0.0.1", 0), Mock); threading.Thread(target=srv.serve_forever, daemon=True).start()
app = create_app({"DB_ENGINE": "sqlite", "SQLITE_PATH": ":memory:", "SECRET_KEY": "t", "MAIL_ENABLED": True,
                  "MAIL_URL": f"http://127.0.0.1:{srv.server_port}/mailer.php", "MAIL_SECRET": "sec",
                  "ADMIN_PASSWORD": "test-only-admin-password"})
c = app.test_client(); fails = []
def check(n, ok, x=""):
    print(("PASS " if ok else "FAIL ") + n + ("" if ok else f" -> {x}")); ok or fails.append(n)
def call(m, p, tok=None, hdr=None, **kw):
    h = {"Authorization": f"Bearer {tok}"} if tok else {}; h.update(hdr or {})
    return call_with_login(c, m, p, tok, headers=h, **kw)

A = call("post", "/auth/login", json={"account": "Admin", "password": "test-only-admin-password"})[1]["token"]
s, d = call("post", "/employees", A, json={"name": "Ana", "email": "ana@x.com", "access": {"quotation": True, "saved": True}})
secret, mail = received[-1]
check("registration e-mail went to the PHP mailer with the shared secret", s == 201 and secret == "sec" and mail["to"] == "ana@x.com")
check("e-mail carries username + temporary password", "ana@x.com" in mail["text"] and "Temporary password:" in mail["text"] and "login.php" in mail["html"])
tmp = mail["text"].split("Temporary password: ")[1].split()[0]
check("emailed password really works", call("post", "/auth/login", json={"account": "ana@x.com", "password": tmp})[0] == 200)
check("response does not leak the password when the mail was sent", d["emailStatus"] == "sent" and "tempPassword" not in d)
mode["fail"] = True
s, d = call("post", "/employees", A, json={"name": "Bo", "email": "bo@x.com", "access": {"quotation": True}})
check("mail failure: account still created, admin gets the password + reason", s == 201 and d["emailStatus"] == "failed" and d["tempPassword"] and "SMTP" in d["emailError"], d)
import contextlib, io
from unittest.mock import patch
from routes import auth as auth_routes
original_randbelow = auth_routes.secrets.randbelow
auth_routes.secrets.randbelow = lambda _: 123456
mail_output = io.StringIO()
with contextlib.redirect_stdout(mail_output):
    forgot_status, forgot_data = call("post", "/auth/forgot/send-code", json={"email": "imabnome@gmail.com"})
    profile_status, _ = call("post", "/profile/send-code", A)
check("forgot mail failure keeps account-independent success response", forgot_status == 200 and forgot_data == {"ok": True})
check("profile mail failure is reported to the signed-in user", profile_status == 502)
check("SMTP failure never prints the verification code", "123456" not in mail_output.getvalue())
app.config["MAIL_ENABLED"] = False
auth_routes._code_send_until.clear()
mail_output = io.StringIO()
with contextlib.redirect_stdout(mail_output):
    disabled_forgot_status, disabled_forgot_data = call("post", "/auth/forgot/send-code", json={"email": "imabnome@gmail.com"})
    disabled_profile_status, _ = call("post", "/profile/password/send-code", A)
check("disabled mail never reports forgot delivery failure as account-specific", disabled_forgot_status == 200 and disabled_forgot_data == {"ok": True})
check("disabled mail reports profile code delivery failure", disabled_profile_status == 502)
check("disabled verification mail does not use console fallback", mail_output.getvalue() == "")
app.config["MAIL_ENABLED"] = True
auth_routes.secrets.randbelow = original_randbelow
mode["fail"] = False

# Server-side code-send cooldowns: duplicate requests are rejected, then accepted after 60 seconds.
auth_routes._code_send_until.clear()
from security import _failures
from db import get_db
with app.app_context():
    admin_id = get_db().one("SELECT id FROM users WHERE role = %s", ("admin",))["id"]
_failures.pop(("profile-code", admin_id), None)
clock = [1000.0]
def fake_now(): return clock[0]
with patch("routes.auth.time.monotonic", side_effect=fake_now), patch("routes.auth.send_mail", return_value="sent"):
    for path, label, token in (
        ("/auth/forgot/send-code", "forgot", None),
        ("/profile/send-code", "personal-details", A),
        ("/profile/password/send-code", "change-password", A),
    ):
        payload = {"email": "imabnome@gmail.com"} if token is None else {}
        status, _ = call("post", path, token, json=payload)
        duplicate_status, duplicate_data = call("post", path, token, json=payload)
        check(f"{label} code send starts successfully", status == 200)
        check(f"{label} duplicate request is blocked for 60 seconds",
              duplicate_status == 429 and duplicate_data.get("retryAfter") == 60)
        clock[0] += 60
        expired_status, _ = call("post", path, token, json=payload)
        check(f"{label} code send is allowed after cooldown expires", expired_status == 200)

# quotation + attachment
call("post", "/suppliers", A, json={"name": "S1"})
item = {"name": "Pen", "brand": "", "sku": "P1", "category": "W", "supplier": "S1", "uom": "box", "stock": 5, "threshold": 1,
        "supplierPrice": 10, "retailMarkup": 10, "wholesaleMarkup": 5, "specialMarkup": 2}
I = call("post", "/inventory", A, json=item)[1]["item"]
item_notice = next((n for n in call("get", "/notifications", A)[1]["notifications"]
                    if n["title"] == "Inventory item added: Pen"), None)
check("inventory notification links to its affected item",
      item_notice is not None
      and item_notice["link"] == f"inventory.php?highlightType=inventory&highlightId={I['id']}")
check("supplier in use cannot be deleted", call("delete", "/suppliers/1", A)[0] == 409)
C = call("post", "/clients", A, json={"name": "Z", "company": "ZCo", "address": "Somewhere"})[1]["client"]
Q = call("post", "/quotations", A, json={"clientId": C["id"], "items": [{"itemId": I["id"], "qty": 2, "unitPrice": 0}]})[1]["quotation"]
s, d = call("post", f"/quotations/{Q['id']}/send", A, json={"to": "client@x.com"})
secret, mail = received[-1]; att = mail["attachments"][0]
check("quotation e-mail has a PDF attachment", s == 200 and att["mime"] == "application/pdf" and base64.b64decode(att["content"])[:5] == b"%PDF-" and att["filename"].endswith(".pdf"))
mode["fail"] = True
check("send fails loudly (502) when the mailer is down", call("post", f"/quotations/{Q['id']}/send", A, json={"to": "client@x.com"})[0] == 502)
mode["fail"] = False

# notifications
n = call("get", "/notifications", A)[1]
titles = [x["title"] for x in n["notifications"]]
check("admin has unread notifications", n["unread"] > 0 and any("New quotation" in title for title in titles))
check("client, inventory, supplier and employee changes are notified",
      all(any(expected in title for title in titles) for expected in
          ("Client added", "Inventory item added", "Supplier added", "New employee registered")))
unread_before = n["unread"]
item_notice_id = item_notice["id"] if item_notice else None
single_notice = next((notification for notification in n["unreadNotifications"]
                      if notification["id"] == item_notice_id), None)
single_read_status = (call("post", "/notifications/read", A, json={"id": item_notice_id})[0]
                      if single_notice else 0)
n = call("get", "/notifications", A)[1]
check("reading one notification leaves other unread notifications unchanged",
      item_notice_id is not None and single_read_status == 200 and n["unread"] == unread_before - 1
      and not any(notification["id"] == item_notice_id for notification in n["unreadNotifications"])
      and n["unread"] > 0)
call("put", f"/clients/{C['id']}", A,
     json={"name": "Z Updated", "company": "ZCo", "address": "Somewhere"})
n = call("get", "/notifications", A)[1]
client_notice = next((x for x in n["notifications"] if x["title"] == "Client updated: ZCo"), None)
check("client updates are notified", client_notice is not None)
check("client notification links to and highlights its affected client",
      client_notice is not None
      and client_notice["link"] == f"clients.php?highlightType=client&highlightId={C['id']}")
for index in range(12):
    status, _ = call("put", f"/clients/{C['id']}", A,
                     json={"name": "Z Updated", "company": f"ZCo {index}", "address": "Somewhere"})
    if status != 200:
        fails.append(f"client update {index} for notification-limit test")
n = call("get", "/notifications", A)[1]
check("notification feed returns only the 10 most recent changes",
      len(n["notifications"]) == 10 and n["notifications"][0]["title"] == "Client updated: ZCo 11")
check("unread notification feed includes every unread change",
      len(n["unreadNotifications"]) > 10
      and n["unread"] == len(n["unreadNotifications"])
      and all(not notification["read"] for notification in n["unreadNotifications"]))
call("post", "/notifications/read", A)
n = call("get", "/notifications", A)[1]
check("mark all read", n["unread"] == 0 and n["unreadNotifications"] == [])

# idle timeout
check("default timeout visible to admin", call("get", "/settings/session", A)[1]["sessionTimeout"] == 30)
check("rejects nonsense timeout", call("put", "/settings/session", A, json={"sessionTimeout": 5000})[0] == 400)
check("admin sets timeout 1 minute", call("put", "/settings/session", A, json={"sessionTimeout": 1})[0] == 200)
from db import get_db
def age(minutes):
    with app.app_context():
        db = get_db(); db.run("UPDATE users SET last_seen = datetime('now', %s) WHERE role = %s", (f"-{minutes} minutes", "admin")); db.commit()
age(5)
check("background poll while idle does not keep the session alive", call("get", "/notifications", A, hdr={"X-Background": "1"})[0] == 401)
check("idle token is rejected (401)", call("get", "/auth/me", A)[0] == 401)
B = call("post", "/auth/login", json={"account": "Admin", "password": "test-only-admin-password"})[1]["token"]
check("signing in again works", call("get", "/auth/me", B)[0] == 200)
with app.app_context():
    acts = [r["activity"] for r in get_db().all("SELECT activity FROM activity_logs")]
check("timeout is logged as Session Timed Out", "Session Timed Out" in acts)
check("timeout 0 turns it off", call("put", "/settings/session", B, json={"sessionTimeout": 0})[0] == 200)
age(500); check("no idle limit when off", call("get", "/auth/me", B)[0] == 200)
print(f"\n{len(fails)} failure(s)"); sys.exit(1 if fails else 0)
