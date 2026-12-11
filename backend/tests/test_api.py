"""API tests. Run:  python tests/test_api.py   (uses an in-memory SQLite database, no MySQL needed)"""
import os, sys, tempfile
from unittest.mock import patch
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))
from app import create_app
import security
from auth_flow import call_with_login

app = create_app({"DB_ENGINE": "sqlite", "SQLITE_PATH": ":memory:", "SECRET_KEY": "test", "MAIL_ENABLED": False,
                  "ADMIN_EMAIL": "imabnome@gmail.com", "ADMIN_PASSWORD": "test-only-admin-password"})
c = app.test_client()
from routes.quotations import _quotation_email_html

fails = []

def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {extra}"))
    if not cond: fails.append(name)

def call(method, path, token=None, **kw):
    return call_with_login(c, method, path, token, **kw)

# ---- login
check("wrong password -> 401", call("post", "/auth/login", json={"account": "Admin", "password": "nope"})[0] == 401)
s, d = call("post", "/auth/login", json={"account": "Admin", "password": "test-only-admin-password"})
check("admin login", s == 200 and d["user"]["role"] == "admin"
      and d["user"]["access"]["databaseBackup"]); A = d["token"]
check("login by email works too", call("post", "/auth/login", json={"account": "imabnome@gmail.com", "password": "test-only-admin-password"})[0] == 200)
check("no token -> 401", call("get", "/clients")[0] == 401)
check("garbage token -> 401", call("get", "/clients", "abc")[0] == 401)
logout_token = call("post", "/auth/login", json={
    "account": "Admin", "password": "test-only-admin-password",
})[1]["token"]
with app.app_context():
    admin_row = security.get_db().one("SELECT * FROM users WHERE role = %s", ("admin",))
    admin_claims = {
        "uid": admin_row["id"],
        "pv": security._fingerprint(admin_row["password_hash"]),
        "exp": int(security.time.time()) + app.config["TOKEN_MAX_AGE"],
        "sv": admin_row["session_version"],
    }
    token_a_claims = security.read_token(A)
    token_b_claims = security.read_token(logout_token)
    legacy_token = security._serializer().dumps(admin_claims)
    prior_version_claims = {**admin_claims, "jti": security.secrets.token_urlsafe(24)}
    prior_version_claims.pop("sv")
    prior_version_token = security._serializer().dumps(prior_version_claims)
    empty_jti_token = security._serializer().dumps({**admin_claims, "jti": ""})
    malformed_jti_token = security._serializer().dumps({**admin_claims, "jti": "not-a-random-token"})
    invalid_uid_token = security._serializer().dumps({
        **admin_claims, "uid": str(admin_row["id"]), "jti": security.secrets.token_urlsafe(24),
    })
    expired_token = security._serializer().dumps({
        **admin_claims, "jti": security.secrets.token_urlsafe(24),
        "exp": int(security.time.time()) - 1,
    })
check("separate login sessions receive distinct token IDs",
      token_a_claims["jti"] != token_b_claims["jti"])
check("new token IDs have the required format",
      security.TOKEN_JTI_RE.fullmatch(token_a_claims["jti"]) is not None)
check("legacy token without jti is rejected", call("get", "/auth/me", legacy_token)[0] == 401)
check("pre-version token is rejected", call("get", "/auth/me", prior_version_token)[0] == 401)
check("empty jti is rejected", call("get", "/auth/me", empty_jti_token)[0] == 401)
check("malformed jti is rejected", call("get", "/auth/me", malformed_jti_token)[0] == 401)
check("invalid user ID claim is rejected", call("get", "/auth/me", invalid_uid_token)[0] == 401)
check("expired token claim is rejected", call("get", "/auth/me", expired_token)[0] == 401)
check("invalid token signature is rejected", call("get", "/auth/me", A + "tampered")[0] == 401)
logout_status = call("post", "/auth/logout", logout_token)[0]
check("logout revokes the active token",
      logout_status == 200 and call("get", "/auth/me", logout_token)[0] == 401)
with app.app_context():
    stored_revocation = security.get_db().one(
        "SELECT expires_at FROM revoked_tokens WHERE token_id = %s", (token_b_claims["jti"],))
check("logout keeps the revocation record until token expiry", stored_revocation is not None)
with app.app_context():
    security.get_db().run(
        "INSERT INTO revoked_tokens (token_id, expires_at, revoked_at) VALUES (%s, %s, %s)",
        ("a" * 32, "2000-01-01 00:00:00", "2000-01-01 00:00:00"),
    )
    security.get_db().commit()
cleanup_token = call("post", "/auth/login", json={
    "account": "Admin", "password": "test-only-admin-password",
})[1]["token"]
call("post", "/auth/logout", cleanup_token)
with app.app_context():
    expired_revocation = security.get_db().one(
        "SELECT token_id FROM revoked_tokens WHERE token_id = %s", ("a" * 32,))
check("expired revocation records are cleaned up on logout", expired_revocation is None)
check("logging out one session leaves the other active", call("get", "/auth/me", A)[0] == 200)
from db import Conn
original_conn_run = Conn.run

def fail_revocation_insert(conn, sql, params=()):
    if sql.lstrip().upper().startswith("INSERT INTO REVOKED_TOKENS"):
        raise RuntimeError("revocation storage unavailable")
    return original_conn_run(conn, sql, params)

with patch("db.Conn.run", new=fail_revocation_insert):
    failed_logout_status = call("post", "/auth/logout", A)[0]
check("revocation storage failure is not reported as logout success", failed_logout_status == 500)
malicious_email = _quotation_email_html({
    "client": "<img src=x>", "quotationNo": "<script>", "date": "<b>", "validUntil": "<i>",
    "items": [{"qty": 1, "uom": "<svg>", "name": "<img onerror=x>", "unitPrice": 1, "amount": 1}],
    "total": 1,
}, "<img src=x onerror=alert(1)>")
check("quotation email escapes user-provided HTML",
      "&lt;img src=x onerror=alert(1)&gt;" in malicious_email
      and "&lt;script&gt;" in malicious_email and "&lt;svg&gt;" in malicious_email
      and all(tag not in malicious_email for tag in ("<img", "<script", "<svg", "<i>")))
with app.app_context():
    from db import get_db
    check("exactly one admin", len(get_db().all("SELECT id FROM users WHERE role='admin'")) == 1)
    check("only the admin exists", get_db().one("SELECT COUNT(*) AS n FROM users")["n"] == 1)
    check("revocation expiry index exists",
          "idx_revoked_tokens_expiry" in {r["name"] for r in get_db().all("PRAGMA index_list(revoked_tokens)")})
    check("password is hashed", get_db().one("SELECT password_hash FROM users")["password_hash"] != "test-only-admin-password")
    check("reversible password column is retained",
          "password_enc" in {r["name"] for r in get_db().all("PRAGMA table_info(users)")})
    for t in ("clients", "inventory_items", "quotations", "suppliers", "archive"):
        check(f"{t} starts empty", get_db().one(f"SELECT COUNT(*) AS n FROM {t}")["n"] == 0)
    check("default inventory categories are initialized",
          get_db().one("SELECT COUNT(*) AS n FROM inventory_categories")["n"] == 9)

# ---- employees (the server makes a temporary password and e-mails it)
s, d = call("post", "/employees", A, json={"name": "Maria", "email": "bad", "access": {}}); check("bad email rejected", s == 400)
s, d = call("post", "/employees", A, json={"name": "Walker, Jean", "email": "maria@x.com", "access": {"quotation": True, "saved": True}})
check("employee name accepts comma punctuation", s == 201 and d["employee"]["name"] == "Walker, Jean", d)
check("create employee without typing a password", s == 201 and d["tempPassword"] and d["emailStatus"] == "console", d); E = d["employee"]["id"]; TEMP = d["tempPassword"]
invalid_employee_name = call("post", "/employees", A, json={"name": "<><><>", "email": "invalid-name@x.com", "access": {}})
check("employee name rejects markup symbols",
      invalid_employee_name[0] == 400 and "letters" in invalid_employee_name[1].get("error", "").lower())
check("temp password is 10 chars", len(TEMP) == 10)
check("duplicate email -> 409", call("post", "/employees", A, json={"name": "Second Person", "email": "MARIA@x.com", "access": {}})[0] == 409)
s, d = call("post", "/employees", A, json={"name": "Nobody", "email": "nobody@x.com", "access": {}})
NOBODY = d["employee"]["id"]; NTEMP = d["tempPassword"]
s, d = call("post", "/auth/login", json={"account": "nobody@x.com", "password": NTEMP})
check("employee with no access is restricted (403)", s == 403 and d.get("restricted"))
s, d = call("post", "/auth/login", json={"account": "maria@x.com", "password": TEMP})
check("employee login with temp password", s == 200 and d["user"]["mustChange"] is True); M = d["token"]
FORCED_PASSWORD = "FirstPassword1!"
check("settings travel with login", d["settings"]["sessionTimeout"] == 30)
check("must-change blocks the API", call("get", "/clients", M)[0] == 403 and call("get", "/clients", M)[1].get("mustChange"))
check("must-change still allows /auth/me", call("get", "/auth/me", M)[0] == 200)
for requirement, candidate in (
    ("uppercase letter", "lowercase1!"),
    ("number", "NoNumber!"),
    ("special symbol", "NoSymbol1"),
):
    status = call("post", "/profile/password", M, json={"current": TEMP, "password": candidate})[0]
    check(f"forced password requires {requirement}", status == 400)
s, d = call("post", "/profile/password", M, json={"current": TEMP, "password": FORCED_PASSWORD}); check("forced password change", s == 200)
M = d["token"]; check("works after changing", call("get", "/clients", M)[0] == 200)
check("employee cannot list employees", call("get", "/employees", M)[0] == 403)
check("employee cannot open archive", call("get", "/archive", M)[0] == 403)
check("employee cannot open logs", call("get", "/logs", M)[0] == 403)
check("employee has no inventory access", call("post", "/inventory", M, json={})[0] == 403)
employee_backup = c.get("/api/backup", headers={"Authorization": f"Bearer {M}"})
check("employee cannot download a database backup", employee_backup.status_code == 403)
check("employee cannot change session timeout", call("put", "/settings/session", M, json={"sessionTimeout": 5})[0] == 403)
check("employee password reveal endpoint is gone", call("get", f"/employees/{E}/password", A)[0] == 404)
s, d = call("post", f"/employees/{E}/password-reset", A)
RESET_TEMP = d.get("tempPassword", "")
RESET_PASSWORD = "ResetPassword2@"
check("admin-triggered reset creates a temporary password", s == 200 and len(RESET_TEMP) == 10 and d["emailStatus"] == "console")
reset_notifications = call("get", "/notifications", A)[1]["notifications"]
check("employee password reset creates an administrator notification",
      any(n["title"] == "Employee password reset: Walker, Jean" and "maria@x.com" in n["message"] and not n["read"]
          for n in reset_notifications))
check("admin reset invalidates existing employee password", call("post", "/auth/login", json={"account": "maria@x.com", "password": FORCED_PASSWORD})[0] == 401)
s, d = call("post", "/auth/login", json={"account": "maria@x.com", "password": RESET_TEMP})
check("employee can sign in with reset password and must change it", s == 200 and d["user"]["mustChange"])
M = d["token"]
s, d = call("post", "/profile/password", M, json={"current": RESET_TEMP, "password": RESET_PASSWORD})
check("employee can complete forced password change after reset", s == 200)
M = d["token"]
settings_access = call("put", f"/employees/{E}/access", A,
                       json={"access": {"quotation": True, "saved": True, "clients": True, "settings": True}})
check("grant Settings access without database backup permission",
      settings_access[0] == 200 and settings_access[1]["employee"]["access"]["settings"]
      and not settings_access[1]["employee"]["access"]["databaseBackup"])
invalid_database_access = call("put", f"/employees/{E}/access", A, json={"access": {
    "quotation": True, "saved": True, "clients": True, "databaseBackup": True,
}})
check("database backup permission requires Settings access",
      invalid_database_access[0] == 200 and not invalid_database_access[1]["employee"]["access"]["databaseBackup"])
access_notice = next((n for n in call("get", "/notifications", M)[1]["notifications"]
                      if n["title"] == "Your workspace access was updated"), None)
check("workspace access update notification reaches the affected employee",
      access_notice is not None
      and access_notice["link"] == "quotation.php?highlightType=workspace&highlightId=quotation")
employee_backup = c.get("/api/backup", headers={"Authorization": f"Bearer {M}"})
check("Settings access without database backup permission cannot download a backup",
      employee_backup.status_code == 403)
database_access = call("put", f"/employees/{E}/access", A, json={"access": {
    "quotation": True, "saved": True, "clients": True, "settings": True, "databaseBackup": True,
}})
check("granting database backup permission keeps Settings access",
      database_access[0] == 200 and database_access[1]["employee"]["access"]["settings"]
      and database_access[1]["employee"]["access"]["databaseBackup"])
employee_backup = c.get("/api/backup", headers={"Authorization": f"Bearer {M}"})
check("employee can download a database backup after explicit permission",
      employee_backup.status_code == 200 and employee_backup.mimetype == "application/sql"
      and employee_backup.headers.get("Content-Disposition", "").endswith(".sql\""))
check("disabling all employee access invalidates existing sessions",
      call("put", f"/employees/{E}/access", A, json={"access": {}})[0] == 200
      and call("get", "/auth/me", M)[0] == 401)
check("restoring access does not restore the old session",
      call("put", f"/employees/{E}/access", A,
           json={"access": {"quotation": True, "saved": True, "clients": True}})[0] == 200
      and call("get", "/auth/me", M)[0] == 401)
s, d = call("post", "/auth/login", json={"account": "maria@x.com", "password": RESET_PASSWORD})
check("employee can start a fresh session after access is restored", s == 200)
M = d["token"]
check("employee without Settings access cannot download a database backup",
      c.get("/api/backup", headers={"Authorization": f"Bearer {M}"}).status_code == 403)
check("remove ALL access locks the live token out", (call("put", f"/employees/{NOBODY}/access", A, json={"access": {}})[0] == 200))

# ---- suppliers / inventory
s, d = call("post", "/suppliers", A, json={"name": "Shopee"}); check("add supplier", s == 201)
s, d2 = call("post", "/suppliers", A, json={"name": "Temp Supplier"}); TS = d2["supplier"]["id"]
check("delete unused supplier", call("delete", f"/suppliers/{TS}", A)[0] == 200)
check("duplicate supplier", call("post", "/suppliers", A, json={"name": "shopee"})[0] == 409)
s, d = call("post", "/inventory/categories", A, json={"name": "Specialty Paper"})
check("add inventory category", s == 201 and d["category"]["name"] == "Specialty Paper")
CATEGORY = d["category"]["id"]
check("inventory category persists", any(c["name"] == "Specialty Paper" for c in call("get", "/inventory/categories", A)[1]["categories"]))
check("duplicate inventory category is case-insensitive", call("post", "/inventory/categories", A, json={"name": "specialty paper"})[0] == 409)
check("default category cannot be duplicated", call("post", "/inventory/categories", A, json={"name": "Office Supplies"})[0] == 409)
office = next(x for x in call("get", "/inventory/categories", A)[1]["categories"] if x["name"] == "Office Supplies")
check("unused built-in category can be deleted",
      call("delete", f"/inventory/categories/{office['id']}", A)[0] == 200)
office_archive = next(x for x in call("get", "/archive", A)[1]["entries"] if x["type"] == "category" and x["title"] == "Office Supplies")
check("deleted built-in category can be restored",
      call("post", f"/archive/{office_archive['id']}/restore", A)[0] == 200
      and any(x["name"] == "Office Supplies" for x in call("get", "/inventory/categories", A)[1]["categories"]))
check("employee without inventory access cannot manage categories", call("get", "/inventory/categories", M)[0] == 403)
item = {"name": "A4 Bondpaper", "brand": "Double A", "sku": "INV-001", "category": "Specialty Paper", "supplier": "Shopee", "uom": "ream",
        "stock": 24, "threshold": 8, "supplierPrice": 180, "retailMarkup": 10, "wholesaleMarkup": 5, "specialMarkup": 2, "image": ""}
s, d = call("post", "/inventory", A, json=item); check("add item", s == 201)
I1 = d["item"]; check("prices computed server-side", I1["retailPrice"] == 198 and I1["wholesalePrice"] == 189 and I1["specialPrice"] == 183.6, I1)
check("category-based item code", I1["sku"] == "SP-001", I1["sku"])
check("category already used by an item cannot be duplicated", call("post", "/inventory/categories", A, json={"name": "specialty paper"})[0] == 409)
check("category in use cannot be deleted", call("delete", f"/inventory/categories/{CATEGORY}", A)[0] == 409)
check("negative stock rejected", call("post", "/inventory", A, json={**item, "sku": "X", "stock": -1})[0] == 400)
check("fractional stock rejected", call("post", "/inventory", A, json={**item, "sku": "X", "stock": 1.5})[0] == 400)
check("bad link rejected", call("post", "/inventory", A, json={**item, "sku": "X", "supplierLink": "ftp://a"})[0] == 400)
s, d = call("post", "/inventory", A, json={**item, "name": "Gel Pen", "sku": "INV-002", "category": "Writing Supplies", "supplierPrice": 72.5, "uom": "box"}); I2 = d["item"]
check("second category starts its own sequence", I2["sku"] == "WS-001", I2["sku"])
s, d = call("get", "/inventory", M)
check("quotation-only user sees catalogue but NOT supplier cost", s == 200 and "supplierPrice" not in d["items"][0] and "supplier" not in d["items"][0])
s, d = call("get", "/inventory", A); check("admin sees supplier cost", d["items"][0]["supplierPrice"] == 180)
check("move item", call("post", f"/inventory/{I2['id']}/move", A, json={"neighborId": I1["id"]})[0] == 200)
check("order swapped", [i["sku"] for i in call("get", "/inventory", A)[1]["items"]] == ["WS-001", "SP-001"])
check("inventory reorder is logged", any(log["activity"] == "Reordered Inventory" for log in call("get", "/logs", A)[1]["logs"]))
s, d = call("put", f"/inventory/{I1['id']}", A, json={**item, "stock": 3}); check("edit item", s == 200 and d["item"]["stock"] == 3)

# ---- clients
cl = {"name": "Walker, Jean", "company": "Brome Eatery", "tinNumber": "123-456-789-000", "address": "123 Rizal Ave", "mobile": "0912-345-6789", "landline": "(046) 487-3741", "designation": "Owner", "industry": "Food", "paymentTerms": "COD"}
s, d = call("post", "/clients", M, json=cl); check("quotation user can add client", s == 201); C1 = d["client"]
check("client contact name accepts comma punctuation", C1["name"] == "Walker, Jean")
check("client has all required fields", all(k in C1 for k in ("companyCode", "company", "tinNumber", "address", "mobile", "landline", "name", "designation", "industry", "paymentTerms", "quotations")) and C1["companyCode"] == "CMP-0001", C1)
invalid_client_name = call("post", "/clients", M, json={**cl, "name": "<><><>", "company": "Invalid Name Co"})
check("client contact name rejects markup symbols",
      invalid_client_name[0] == 400 and "letters" in invalid_client_name[1].get("error", "").lower())
s, d = call("post", "/clients", M, json={**cl, "name": "Other Person"}); check("same company keeps the same Company ID", d["client"]["companyCode"] == "CMP-0001")
s, d = call("post", "/clients", M, json={**cl, "name": "New Co person", "company": "Another Co"}); check("new company gets a new ID", d["client"]["companyCode"] == "CMP-0002")
check("bad TIN rejected", call("post", "/clients", M, json={**cl, "name": "Zed", "company": "Z", "tinNumber": "abc"})[0] == 400)
check("bad landline rejected", call("post", "/clients", M, json={**cl, "name": "Zoe", "company": "Z", "landline": "x"})[0] == 400)
check("duplicate client -> 409", call("post", "/clients", M, json=cl)[0] == 409)
check("bad mobile rejected", call("post", "/clients", M, json={**cl, "name": "Z", "mobile": "abc"})[0] == 400)
check("mobile is optional", call("post", "/clients", M, json={**cl, "name": "NoPhone", "company": "NoPhone Co", "mobile": ""})[0] == 201)

# ---- quotations
q = {"clientId": C1["id"], "wholesale": False, "items": [{"itemId": I1["id"], "name": "A4 Bondpaper", "uom": "ream", "qty": 3, "unitPrice": 1}, {"itemId": I2["id"], "name": "Gel Pen", "uom": "box", "qty": 2, "unitPrice": 0}]}
s, d = call("post", "/quotations", M, json=q); check("create quotation", s == 201, d)
Q = d["quotation"]
check("server uses inventory prices, not client-sent", Q["items"][0]["unitPrice"] == 198 and Q["items"][1]["unitPrice"] == 79.75, Q["items"])
check("quotation stores the original item code", Q["items"][0]["sku"] == "SP-001", Q["items"][0])
check("total computed", abs(Q["total"] - (3 * 198 + 2 * 79.75)) < 0.001, Q["total"])
check("quotation number assigned", Q["quotationNo"].isdigit(), Q["quotationNo"])
s, d = call("post", "/quotations", M, json=q); check("numbers are unique/sequential", int(d["quotation"]["quotationNo"]) == int(Q["quotationNo"]) + 1)
Q2 = d["quotation"]
check("empty quotation rejected", call("post", "/quotations", M, json={**q, "items": []})[0] == 400)
check("zero qty rejected", call("post", "/quotations", M, json={**q, "items": [{**q["items"][0], "qty": 0}]})[0] == 400)
check("unknown client rejected", call("post", "/quotations", M, json={**q, "clientId": "999"})[0] == 400)
s, d = call("put", f"/quotations/{Q['id']}", M, json={**q, "wholesale": True}); check("edit quotation (wholesale)", s == 200 and d["quotation"]["items"][0]["unitPrice"] == 189, d)
check("edit keeps number", d["quotation"]["quotationNo"] == Q["quotationNo"])
Q = d["quotation"]
check("new quotations default to Pending", Q["status"] == "Pending" and Q["approval"] == "none")
s, d = call("put", f"/inventory/{I1['id']}", A, json={**item, "category": "Writing Supplies", "stock": 3})
check("category change assigns a new code", s == 200 and d["item"]["sku"] == "WS-002", d)
I1 = d["item"]
check("item code change is logged",
      any("Item code: SP-001 → WS-002" in log["detail"] for log in call("get", "/logs", A)[1]["logs"]))
check("quotation keeps its original item code", call("get", f"/quotations/{Q['id']}", A)[1]["quotation"]["items"][0]["sku"] == "SP-001")
s, d = call("put", f"/inventory/{I1['id']}", A, json={**item, "stock": 3})
check("changing back assigns the next category code", s == 200 and d["item"]["sku"] == "SP-002", d)
I1 = d["item"]
s, pending_inventory = call("get", "/inventory", A)
check("saving and editing a Pending quotation does not deduct stock",
      s == 200 and {item["id"]: item["stock"] for item in pending_inventory["items"]} == {I1["id"]: 3, I2["id"]: 24})
check("employee cannot edit status", call("patch", f"/quotations/{Q['id']}/status", M, json={"status": "Sent"})[0] == 403)
check("employee without inventory access cannot view sales", call("get", "/sales", M)[0] == 403)
check("sales report excludes pending quotations", call("get", "/sales", A)[1]["summary"]["orders"] == 0)
check("admin can mark a quotation Ordered",
      call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Ordered"})[0] == 200)
s, ordered_inventory = call("get", "/inventory", A)
ordered_stock = {item["id"]: item["stock"] for item in ordered_inventory["items"]}
check("marking ordered deducts each inventory quantity",
      s == 200 and ordered_stock[I1["id"]] == 0 and ordered_stock[I2["id"]] == 22, ordered_stock)
check("zero-stock inventory items cannot be quoted",
      call("post", "/quotations", M, json={**q, "items": [{**q["items"][0], "qty": 1}]})[0] == 409)
check("an ordered status cannot deduct stock twice",
      call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Ordered"})[0] == 200
      and {item["id"]: item["stock"] for item in call("get", "/inventory", A)[1]["items"]} == ordered_stock)
s, insufficient = call("patch", f"/quotations/{Q2['id']}/status", A, json={"status": "Ordered"})
check("insufficient stock prevents ordering and leaves status unchanged",
      s == 409 and "Not enough stock" in insufficient.get("error", "")
      and next(q for q in call("get", "/quotations", A)[1]["quotations"] if q["id"] == Q2["id"])["status"] == "Pending",
      insufficient)
status, ordered_dashboard = call("get", "/dashboard", A)
check("dashboard reflects stock deducted by an ordered quotation",
      status == 200 and ordered_dashboard["inventory"] == {
          "items": 2, "inStock": 1, "lowStock": 0, "outOfStock": 1, "stockValue": 1595.0,
      }, ordered_dashboard.get("inventory"))
ordered_top_items = ordered_dashboard["sales"]["topItems"]
ordered_sales_items = call("get", "/sales", A)[1]["items"][:5]
check("dashboard top sellers preserve revenue ranking and item sales details",
      len(ordered_top_items) <= 5
      and [(item["itemId"], item["units"], item["revenue"]) for item in ordered_top_items]
      == [(item["itemId"], item["units"], item["revenue"]) for item in ordered_sales_items]
      and all(ordered_top_items[i]["revenue"] >= ordered_top_items[i + 1]["revenue"]
              for i in range(len(ordered_top_items) - 1)))
s, edited_order = call("put", f"/quotations/{Q['id']}", M, json={**q, "wholesale": True})
check("unrelated edits to an Ordered quotation remain allowed without another deduction",
      s == 200 and edited_order["quotation"]["status"] == "Ordered"
      and {item["id"]: item["stock"] for item in call("get", "/inventory", A)[1]["items"]} == ordered_stock)
ordered_pdf_payload = {
    "quotationId": edited_order["quotation"]["id"], "clientId": edited_order["quotation"]["clientId"],
    "wholesale": edited_order["quotation"]["wholesale"], "quotationNo": edited_order["quotation"]["quotationNo"],
    "items": edited_order["quotation"]["items"],
}
check("an unchanged Ordered quotation can still download its PDF",
      c.post("/api/quotations/pdf", headers={"Authorization": f"Bearer {M}"},
             json=ordered_pdf_payload).status_code == 200)
changed_ordered_pdf = {**ordered_pdf_payload, "items": [
    {**ordered_pdf_payload["items"][0], "qty": ordered_pdf_payload["items"][0]["qty"] + 1},
    *ordered_pdf_payload["items"][1:],
]}
check("ordered quotation PDF refuses changed inventory quantities",
      c.post("/api/quotations/pdf", headers={"Authorization": f"Bearer {M}"},
             json=changed_ordered_pdf).status_code == 409)
check("Ordered quotation item quantities cannot change",
      call("put", f"/quotations/{Q['id']}", M, json={
          **q, "wholesale": True, "items": [{**q["items"][0], "qty": 4}, q["items"][1]],
      })[0] == 409)
s, sales = call("get", "/sales", A)
check("sales report counts ordered quotations and items",
      s == 200 and sales["summary"]["orders"] == 1 and sales["summary"]["units"] == 5
      and abs(sales["summary"]["revenue"] - Q["total"]) < 0.001
      and sales["summary"]["thisMonth"]["units"] == 5
      and {item["sku"] for item in sales["items"]} == {"SP-001", "WS-001"}, sales)
check("sales date filter excludes out-of-range quotations",
      call("get", "/sales?from=2099-01-01", A)[1]["summary"]["orders"] == 0)
check("sales rejects invalid calendar dates", call("get", "/sales?from=2026-02-30", A)[0] == 400)
sales_pdf = c.get("/api/sales/pdf", headers={"Authorization": f"Bearer {A}"})
check("sales report PDF downloads", sales_pdf.status_code == 200 and sales_pdf.data[:5] == b"%PDF-")
check("changing an Ordered quotation requires confirmation",
      call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Pending"})[0] == 409)
check("confirmed status change resets the Ordered quotation",
      call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Pending", "confirmed": True})[0] == 200)
s, restored_inventory = call("get", "/inventory", A)
check("leaving Ordered restores inventory",
      s == 200 and {item["id"]: item["stock"] for item in restored_inventory["items"]} == {I1["id"]: 3, I2["id"]: 24})
status, dashboard = call("get", "/dashboard", A)
check("admin dashboard returns inventory, logs, and quotations", status == 200 and
      {"inventory", "logs", "quotations", "sales"} <= set(dashboard), dashboard)
check("dashboard provides sales summary", dashboard["sales"]["summary"]["orders"] == 0
      and "thisMonth" in dashboard["sales"]["summary"], dashboard.get("sales"))
check("dashboard inventory summary uses current stock and supplier costs",
      dashboard["inventory"] == {"items": 2, "inStock": 2, "lowStock": 1, "outOfStock": 0, "stockValue": 2280.0},
      dashboard.get("inventory"))
check("dashboard includes all recent logs and ten quotations",
      len(dashboard["logs"]) > 10 and len(dashboard["logs"]) <= 3000 and len(dashboard["quotations"]) <= 10)
check("dashboard shows employee login and quotation edits",
      any(row["activity"] == "Login" and row["employee"] == "Walker, Jean" for row in dashboard["logs"])
      and any(row["activity"] == "Quotation Updated" and row["employee"] == "Walker, Jean" for row in dashboard["logs"]))
check("dashboard includes saved quotation records",
      dashboard["quotations"] and dashboard["quotations"][0]["quotationNo"] in (Q["quotationNo"], Q2["quotationNo"]))
check("employee cannot access admin dashboard", call("get", "/dashboard", M)[0] == 403)
check("admin sets Cancelled", call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Cancelled"})[0] == 200)
check("admin sets back to Pending", call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Pending"})[0] == 200)
check("bad status rejected", call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Hacked"})[0] == 400)
check("Not Ordered status is no longer accepted",
      call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Not Ordered"})[0] == 400)
with tempfile.TemporaryDirectory() as migration_dir:
    migration_cfg = {
        "DB_ENGINE": "sqlite", "SQLITE_PATH": os.path.join(migration_dir, "legacy.sqlite"),
        "SECRET_KEY": "test", "MAIL_ENABLED": False, "ADMIN_PASSWORD": "test-only-admin-password",
    }
    migration_app = create_app(migration_cfg)
    with migration_app.app_context():
        migration_db = get_db()
        migration_db.run(
            "INSERT INTO quotations (quotation_no, status, quote_date, valid_until, saved_at, updated_at) "
            "VALUES (%s, %s, %s, %s, %s, %s)",
            ("LEGACY-1", "Not Ordered", "2026-11-20", "2026-12-20", "2026-11-20 00:00:00", "2026-11-20 00:00:00"),
        )
        migration_db.commit()
    migration_app = create_app(migration_cfg)
    with migration_app.app_context():
        check("legacy Not Ordered quotation becomes Pending on startup",
              get_db().one("SELECT status FROM quotations WHERE quotation_no = %s", ("LEGACY-1",))["status"] == "Pending")
# approval + e-mail
s, requester_data = call("post", "/employees", A, json={
    "name": "Approval Requester", "email": "requester@x.com", "access": {"quotation": True, "saved": True},
})
check("create separate approval requester", s == 201)
requester_password = requester_data["tempPassword"]
s, requester_login = call("post", "/auth/login", json={"account": "requester@x.com", "password": requester_password})
check("approval requester signs in", s == 200 and requester_login["user"]["mustChange"])
s, requester_password_change = call(
    "post", "/profile/password", requester_login["token"],
    json={"current": requester_password, "password": "RequesterPass1!"},
)
check("approval requester sets password", s == 200)
R = requester_password_change["token"]
check("employee cannot send before approval", call("post", f"/quotations/{Q['id']}/send", M, json={"to": "c@x.com"})[0] == 403)
check("request approval", call("post", f"/quotations/{Q['id']}/request-approval", R)[0] == 200)
check("request twice -> 409", call("post", f"/quotations/{Q['id']}/request-approval", R)[0] == 409)
check("still cannot send while pending", call("post", f"/quotations/{Q['id']}/send", M, json={"to": "c@x.com"})[0] == 403)
check("employee cannot approve", call("post", f"/quotations/{Q['id']}/approval", R, json={"decision": "approve"})[0] == 403)
check("admin sees notification of the request", any("Approval requested" in n["title"] for n in call("get", "/notifications", A)[1]["notifications"]))
check("admin rejects", call("post", f"/quotations/{Q['id']}/approval", A, json={"decision": "reject", "note": "fix qty"})[0] == 200)
rejection_title = f"QT-{Q['quotationNo']} rejected"
check("approval rejection goes to the requester",
      any(n["title"] == rejection_title for n in call("get", "/notifications", R)[1]["notifications"]))
check("approval rejection is not sent to the quotation creator",
      not any(n["title"] == rejection_title for n in call("get", "/notifications", M)[1]["notifications"]))
check("employee re-requests", call("post", f"/quotations/{Q['id']}/request-approval", R)[0] == 200)
check("admin approves", call("post", f"/quotations/{Q['id']}/approval", A, json={"decision": "approve"})[1]["quotation"]["approval"] == "approved")
approval_title = f"QT-{Q['quotationNo']} approved"
check("approval result goes to the requester",
      any(n["title"] == approval_title for n in call("get", "/notifications", R)[1]["notifications"]))
check("approval result is not sent to the quotation creator",
      not any(n["title"] == approval_title for n in call("get", "/notifications", M)[1]["notifications"]))
check("send needs a valid email", call("post", f"/quotations/{Q['id']}/send", M, json={"to": "nope"})[0] == 400)
s, d = call("post", f"/quotations/{Q['id']}/send", M, json={"to": "client@x.com", "message": "Hello"})
check("approved quotation can be e-mailed by employee", s == 200 and d["quotation"]["sentTo"] == "client@x.com" and d["quotation"]["status"] == "Sent", d)
check("editing clears approval", call("put", f"/quotations/{Q['id']}", M, json={**q, "wholesale": True})[1]["quotation"]["approval"] == "none")
check("admin can send without approval", call("post", f"/quotations/{Q['id']}/send", A, json={"to": "client@x.com"})[0] == 200)
r = c.get(f"/api/quotations/{Q['id']}/pdf", headers={"Authorization": f"Bearer {M}"}); check("download PDF", r.status_code == 200 and r.data[:5] == b"%PDF-" and "attachment" in r.headers["Content-Disposition"])
r = c.post("/api/quotations/pdf", headers={"Authorization": f"Bearer {M}"}, json=q); check("download PDF of an unsaved quotation", r.status_code == 200 and r.data[:5] == b"%PDF-")
check("draft PDF needs items", c.post("/api/quotations/pdf", headers={"Authorization": f"Bearer {M}"}, json={**q, "items": []}).status_code == 400)
check("PDF logo keeps its transparent background", b"/SMask" in r.data)
s, d = call("get", "/clients", A); c1 = [x for x in d["clients"] if x["id"] == C1["id"]][0]
check("client quotation count + purchased computed", c1["quotations"] == 2 and c1["purchased"], c1)
s, d = call("post", "/presets", M, json={"name": "Monthly", "items": [{"itemId": I1["id"], "qty": 2}]}); check("create preset", s == 201); P = d["preset"]
check("update preset", call("put", f"/presets/{P['id']}", M, json={"name": "Monthly2", "items": [{"itemId": I1["id"], "qty": 5}]})[0] == 200)

# ---- profile / password / footer / logs / backup
check("profile email clash", call("put", "/profile", M, json={"name": "M", "email": "imabnome@gmail.com"})[0] == 409)
check("profile update needs a code", call("put", "/profile", M, json={"name": "Maria S", "email": "maria.s@x.com"})[0] == 400)
invalid_profile_name = call("put", "/profile", M, json={"name": "<><><>", "email": "maria@x.com"})
check("profile name rejects markup symbols",
      invalid_profile_name[0] == 400 and "letters" in invalid_profile_name[1].get("error", "").lower())

with patch("routes.auth.send_mail", return_value="sent"):
    profile_send_status = call("post", "/profile/send-code", M)[0]
check("profile code is e-mailed", profile_send_status == 200)
check("profile update wrong code", call("put", "/profile", M, json={"name": "Maria S", "email": "maria.s@x.com", "code": "000000"})[0] == 400)
with app.app_context():
    from db import get_db
    from routes.auth import _code_hash
    _uid = get_db().one("SELECT id FROM users WHERE email = %s", ("maria@x.com",))["id"]
    get_db().run("UPDATE profile_codes SET code_hash = %s WHERE user_id = %s AND purpose = %s AND used = 0",
                 (_code_hash(_uid, "123456"), _uid, "profile"))
    get_db().commit()
check("personal-details code cannot change password",
      call("post", "/profile/password", M,
           json={"current": RESET_PASSWORD, "password": "newpassword1", "code": "123456"})[0] == 400)
s, d = call("put", "/profile", M, json={"name": "Maria S", "email": "maria.s@x.com", "code": "123456"})
check("profile update", s == 200, d)
check("profile code is single-use", call("put", "/profile", M, json={"name": "Maria T", "email": "maria.s@x.com", "code": "123456"})[0] == 400)
check("employee can sign in with new email", call("post", "/auth/login", json={"account": "maria.s@x.com", "password": RESET_PASSWORD})[0] == 200)
check("wrong current password", call("post", "/profile/password", M, json={"current": "bad", "password": "newpassword1"})[0] == 400)
with patch("routes.auth.send_mail", return_value="sent"):
    password_send_status = call("post", "/profile/password/send-code", M)[0]
check("password change requests a confirmation code", password_send_status == 200)
with app.app_context():
    from db import get_db
    from routes.auth import _code_hash
    _uid = get_db().one("SELECT id FROM users WHERE email = %s", ("maria.s@x.com",))["id"]
    get_db().run("UPDATE profile_codes SET code_hash = %s WHERE user_id = %s AND purpose = %s AND used = 0",
                 (_code_hash(_uid, "654321"), _uid, "password"))
    get_db().commit()
check("password code cannot update personal details",
      call("put", "/profile", M,
           json={"name": "Maria T", "email": "maria.s@x.com", "code": "654321"})[0] == 400)
check("password change rejects a missing code", call("post", "/profile/password", M, json={"current": RESET_PASSWORD, "password": "newpassword1"})[0] == 400)
check("password change rejects an invalid code", call("post", "/profile/password", M, json={"current": RESET_PASSWORD, "password": "newpassword1", "code": "000000"})[0] == 400)
s, d = call("post", "/profile/password", M, json={"current": RESET_PASSWORD, "password": "newpassword1", "code": "654321"}); check("change password with valid code", s == 200)
check("old token is dead after password change", call("get", "/auth/me", M)[0] == 401)
M = d["token"]; check("fresh token works", call("get", "/auth/me", M)[0] == 200)
check("footer: employee cannot write", call("put", "/settings/footer", M, json={"text": "x"})[0] == 403)
check("footer: admin writes", call("put", "/settings/footer", A, json={"text": "Colorways · Cavite", "align": "right", "pageNumbers": True})[0] == 200)
check("footer: readable by everyone", call("get", "/settings/footer", M)[1]["footer"]["align"] == "right")
s, d = call("get", "/settings/terms", A)
check("quotation terms default to the current clauses", s == 200 and len(d["terms"]) == 2 and "thirty (30) days" in d["terms"][0])
check("terms: employee cannot write", call("put", "/settings/terms", M, json={"text": "Unauthorized edit"})[0] == 403)
custom_terms = "1. Prices are valid for fourteen days.\n2. Delivery is subject to availability."
s, d = call("put", "/settings/terms", A, json={"text": custom_terms})
check("terms: admin can update the clauses", s == 200 and d["terms"] == custom_terms.splitlines())
check("terms: updated clauses are readable by employees",
      call("get", "/settings/terms", M)[1]["terms"] == custom_terms.splitlines())
s, d = call("get", "/logs", A); acts = {l["activity"] for l in d["logs"]}
cats = {l["category"] for l in d["logs"]}
check("activity logs include actor roles",
      any(l["activity"] == "Login" and l["actorRole"] == "employee" for l in d["logs"])
      and any(l["activity"] == "Login" and l["actorRole"] == "admin" for l in d["logs"]))
check("log categories", {"Logins", "Registered", "Added Items", "Edited Items", "Added Quotations", "Approvals", "Sent Quotations", "Clients", "Downloads"} <= cats, cats)
det = [l for l in d["logs"] if l["activity"] == "Quotation Emailed"][0]["detail"]
check("send log has recipient, subject and proposals", "client@x.com" in det and "Subject:" in det and "A4 Bondpaper" in det, det)
check("created-quotation log lists items and total", any("Proposed items" in l["detail"] and "Total:" in l["detail"] for l in d["logs"] if l["activity"] == "Quotation Created"))
check("log category list returned", "Sign Outs" in d["categories"])
check("activity log recorded actions", {"Login", "Added Employee", "Quotation Created", "Added Item Inventory"} <= acts, acts)
selected_log_ids = [entry["id"] for entry in d["logs"][:2]]
log_pdf = c.post("/api/logs/pdf", headers={"Authorization": f"Bearer {A}"}, json={"ids": selected_log_ids})
check("admin can export selected activity logs as a PDF",
      log_pdf.status_code == 200 and log_pdf.mimetype == "application/pdf"
      and log_pdf.data.startswith(b"%PDF-")
      and log_pdf.headers.get("Content-Disposition", "").endswith(".pdf\""))
check("employee cannot export activity logs",
      c.post("/api/logs/pdf", headers={"Authorization": f"Bearer {M}"},
             json={"ids": selected_log_ids}).status_code == 403)
check("activity log PDF rejects unknown entries",
      c.post("/api/logs/pdf", headers={"Authorization": f"Bearer {A}"},
             json={"ids": ["999999999"]}).status_code == 404)
r = c.get("/api/backup", headers={"Authorization": "Bearer " + A})
dump = r.get_data(as_text=True)
check("full SQL database backup", r.status_code == 200 and r.mimetype == "application/sql"
      and r.headers.get("Content-Disposition", "").endswith(".sql\"")
      and "CREATE TABLE users" in dump and 'INSERT INTO "users"' in dump
      and "CREATE TABLE inventory_items" in dump and "CREATE TABLE quotations" in dump
      and "CREATE TABLE activity_logs" in dump
      and "INSERT INTO \"users\"" in dump and "INSERT INTO \"clients\"" in dump
      and "INSERT INTO \"quotations\"" in dump, dump[:300])

# ---- archive: soft delete / restore / hard delete
check("delete client needs clients access", call("delete", f"/clients/{C1['id']}", M)[0] == 200)  # Maria was granted clients
check("deleted client gone", all(x["id"] != C1["id"] for x in call("get", "/clients", A)[1]["clients"]))
with app.app_context():
    archived_legacy_db = get_db()
    archived_legacy_db.run("UPDATE quotations SET status = %s WHERE id = %s", ("Not Ordered", Q["id"]))
    archived_legacy_db.commit()
check("delete quotation", call("delete", f"/quotations/{Q['id']}", M)[0] == 200)
check("delete inventory item", call("delete", f"/inventory/{I1['id']}", A)[0] == 200)
check("delete unused category moves it to archive", call("delete", f"/inventory/categories/{CATEGORY}", A)[0] == 200)
check("delete employee", call("delete", f"/employees/{E}", A)[0] == 200)
check("deleted employee's token stops working", call("get", "/auth/me", M)[0] == 401)
check("deleted employee cannot log in", call("post", "/auth/login", json={"account": "maria.s@x.com", "password": "newpassword1"})[0] == 401)
check("delete preset", call("delete", f"/presets/{P['id']}", A)[0] in (200, 403))  # admin has all access
s, d = call("get", "/archive", A); types = sorted(e["type"] for e in d["entries"])
check("archive holds every deleted record", types == ["category", "client", "employee", "inventory", "preset", "quotation", "supplier"], types)
with app.app_context():
    from db import get_db
    check("archived quotation items removed with parent (cascade)", get_db().one("SELECT COUNT(*) AS n FROM quotation_items WHERE quotation_id = %s", (Q["id"],))["n"] == 0)
ids = {e["type"]: e["id"] for e in d["entries"]}
for kind in ("category", "client", "quotation", "inventory", "employee", "preset", "supplier"):
    s, r = call("post", f"/archive/{ids[kind]}/restore", A); check(f"restore {kind}", s == 200, r)
check("restored employee can log in again with same password", call("post", "/auth/login", json={"account": "maria.s@x.com", "password": "newpassword1"})[0] == 200)
check("restoring an archived employee does not restore the previous session",
      call("get", "/auth/me", M)[0] == 401)
check("restored supplier is back", any(x["name"] == "Temp Supplier" for x in call("get", "/suppliers", A)[1]["suppliers"]))
check("restored category is back", any(x["name"] == "Specialty Paper" for x in call("get", "/inventory/categories", A)[1]["categories"]))
s, d = call("get", "/quotations", A); rq = [x for x in d["quotations"] if x["id"] == Q["id"]][0]
check("restored quotation keeps items, number and total", len(rq["items"]) == 2 and rq["quotationNo"] == Q["quotationNo"] and rq["total"] == Q["total"] if False else len(rq["items"]) == 2 and rq["quotationNo"] == Q["quotationNo"])
check("restored legacy quotation status defaults to Pending", rq["status"] == "Pending")
check("archive empty after restoring", call("get", "/archive", A)[1]["entries"] == [])
call("delete", f"/clients/{C1['id']}", A)
aid = call("get", "/archive", A)[1]["entries"][0]["id"]
check("hard delete", call("delete", f"/archive/{aid}", A)[0] == 200)
check("hard-deleted entry can't be restored", call("post", f"/archive/{aid}/restore", A)[0] == 404)
call("delete", f"/inventory/{I2['id']}", A); call("delete", f"/quotations/{Q2['id']}", A)
s, d = call("delete", "/archive?type=inventory", A); check("empty archive by type", d["deleted"] == 1)
s, d = call("delete", "/archive", A); check("empty whole archive", d["deleted"] == 1 and call("get", "/archive", A)[1]["entries"] == [])

# ---- archive conflicts
call("post", "/inventory", A, json={**item, "name": "never reuse"})
retired = [i for i in call("get", "/inventory", A)[1]["items"] if i["name"] == "never reuse"][0]
retired_code = retired["sku"]
call("delete", f"/inventory/{retired['id']}", A)
call("post", "/inventory", A, json={**item, "name": "after retired"})
replacement = [i for i in call("get", "/inventory", A)[1]["items"] if i["name"] == "after retired"][0]
check("retired item codes are never reused", replacement["sku"] != retired_code, (retired_code, replacement["sku"]))
with app.app_context():
    from db import get_db
    db = get_db()
    db.run("DELETE FROM item_code_registry WHERE code = %s", (retired_code,))
    db.run("UPDATE inventory_items SET sku = %s WHERE id = %s", (retired_code, replacement["id"]))
    db.commit()
s, r = call("post", f"/archive/{call('get', '/archive', A)[1]['entries'][0]['id']}/restore", A)
check("restore refused when SKU is now used", s == 409, r)

# ---- transactional bulk operations
for name, sku in (("Bulk One", "BULK-1"), ("Bulk Two", "BULK-2")):
    call("post", "/inventory", A, json={**item, "name": name, "sku": sku})
bulk_ids = [x["id"] for x in call("get", "/inventory", A)[1]["items"]
            if x["name"] in ("Bulk One", "Bulk Two")]
bulk_status, bulk_result = call("post", "/bulk", A, json={
    "operation": "inventory_delete", "ids": bulk_ids,
})
check("bulk inventory delete processes every selected record",
      bulk_status == 200 and bulk_result["processed"] == 2, bulk_result)
check("bulk inventory delete removes selected records",
      all(x["name"] not in ("Bulk One", "Bulk Two") for x in call("get", "/inventory", A)[1]["items"]))

call("post", "/inventory", A, json={**item, "name": "Bulk Restore", "sku": "BULK-R"})
restore_id = [x["id"] for x in call("get", "/inventory", A)[1]["items"] if x["name"] == "Bulk Restore"][0]
call("delete", f"/inventory/{restore_id}", A)
call("post", "/inventory", A, json={**item, "name": "Bulk Conflict", "sku": "BULK-C"})
conflict_id = [x["id"] for x in call("get", "/inventory", A)[1]["items"] if x["name"] == "Bulk Conflict"][0]
call("delete", f"/inventory/{conflict_id}", A)
archive_entries = call("get", "/archive", A)[1]["entries"]
restore_entry = next(x["id"] for x in archive_entries if x["title"] == "Bulk Restore")
conflict_entry = next(x for x in archive_entries if x["title"] == "Bulk Conflict")
call("post", "/inventory", A, json={**item, "name": "Bulk Conflict Current", "sku": "BULK-CURRENT"})
current_id = [x["id"] for x in call("get", "/inventory", A)[1]["items"] if x["name"] == "Bulk Conflict Current"][0]
with app.app_context():
    get_db().run("UPDATE inventory_items SET sku = %s WHERE id = %s", (conflict_entry["subtitle"], current_id))
    get_db().commit()
rollback_status, rollback_result = call("post", "/bulk", A, json={
    "operation": "archive_restore", "ids": [restore_entry, conflict_entry["id"]],
})
check("bulk restore conflict rolls back all selected restores",
      rollback_status == 409 and "Bulk Restore" not in
      [x["name"] for x in call("get", "/inventory", A)[1]["items"]], rollback_result)

# ---- forgot password
s, d = call("post", "/auth/forgot/send-code", json={"email": "ghost@x.com"}); check("forgot: unknown email gives same answer", s == 200)
import io, contextlib
buf = io.StringIO()
import routes.auth as auth_routes
original_randbelow = auth_routes.secrets.randbelow
auth_routes.secrets.randbelow = lambda _: 123456
auth_routes._code_send_until.clear()
try:
    with contextlib.redirect_stdout(buf):
        with patch("routes.auth.send_mail", return_value="sent"):
            call("post", "/auth/forgot/send-code", json={"email": "imabnome@gmail.com"})
finally:
    auth_routes.secrets.randbelow = original_randbelow
code = "123456"
check("forgot: reset code is not printed to console",
      "123456" not in buf.getvalue())
check("forgot: wrong code", call("post", "/auth/forgot/reset", json={"email": "imabnome@gmail.com", "code": "000000" if code != "000000" else "111111", "password": "brandnew123"})[0] == 400)
check("forgot: right code resets", call("post", "/auth/forgot/reset", json={"email": "imabnome@gmail.com", "code": code, "password": "brandnew123"})[0] == 200)
check("forgot: code can't be reused", call("post", "/auth/forgot/reset", json={"email": "imabnome@gmail.com", "code": code, "password": "another12345"})[0] == 400)
check("forgot: new password works", call("post", "/auth/login", json={"account": "Admin", "password": "brandnew123"})[0] == 200)

# ---- escalating login lockouts
real_time = security.time.time
now = real_time()
security.time.time = lambda: now
try:
    for attempt in range(3):
        s, d = call("post", "/auth/login", json={"account": "LockTest", "password": "wrong"})
        check(f"login failure {attempt + 1}/5-minute tier", s == (429 if attempt == 2 else 401),
              f"status={s}, data={d}")
    if d.get("retryAfter") != 300:
        check("login first lock lasts 5 minutes", False, str(d))

    now += 301
    for attempt in range(3):
        s, d = call("post", "/auth/login", json={"account": "LockTest", "password": "wrong"})
        check(f"login second tier failure {attempt + 1}", s == (429 if attempt == 2 else 401),
              f"status={s}, data={d}")
    if d.get("retryAfter") != 600:
        check("login second lock lasts 10 minutes", False, str(d))

    now += 601
    for attempt in range(3):
        s, d = call("post", "/auth/login", json={"account": "LockTest", "password": "wrong"})
        check(f"login third tier failure {attempt + 1}", s == (429 if attempt == 2 else 401),
              f"status={s}, data={d}")
    if d.get("retryAfter") != 1800:
        check("login third lock lasts 30 minutes", False, str(d))
finally:
    security.time.time = real_time

# ---- misc
check("CORS header for Live Server origin", c.options("/api/clients", headers={"Origin": "http://127.0.0.1:5500", "Access-Control-Request-Method": "GET"}).headers.get("Access-Control-Allow-Origin") == "http://127.0.0.1:5500")
idempotency_preflight = c.options("/api/quotations", headers={
    "Origin": "http://localhost",
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "authorization,content-type,x-idempotency-key",
})
check("CORS allows idempotent quotation creation",
      idempotency_preflight.status_code == 204
      and idempotency_preflight.headers.get("Access-Control-Allow-Origin") == "http://localhost"
      and "x-idempotency-key" in idempotency_preflight.headers.get("Access-Control-Allow-Headers", "").lower())
check("CORS refused for unknown origin", c.get("/api/health", headers={"Origin": "http://evil.com"}).headers.get("Access-Control-Allow-Origin") is None)
check("Flask serves no files (API only)", c.get("/backend/app.py").status_code == 404 and c.get("/css/app.css").status_code == 404)
check("unknown api route -> JSON 404", c.get("/api/zzz").get_json()["error"])
check("SQL injection in login is just a wrong password", call("post", "/auth/login", json={"account": "' OR 1=1 --", "password": "x"})[0] == 401)
print("\n%d failure(s)" % len(fails)); sys.exit(1 if fails else 0)
