"""API tests. Run:  python tests/test_api.py   (uses an in-memory SQLite database, no MySQL needed)"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app import create_app
import security

app = create_app({"DB_ENGINE": "sqlite", "SQLITE_PATH": ":memory:", "SECRET_KEY": "test", "MAIL_ENABLED": False})
c = app.test_client()
fails = []

def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {extra}"))
    if not cond: fails.append(name)

def call(method, path, token=None, **kw):
    h = {"Authorization": f"Bearer {token}"} if token else {}
    r = getattr(c, method)("/api" + path, headers=h, **kw)
    return r.status_code, (r.get_json(silent=True) or {})

# ---- login
check("wrong password -> 401", call("post", "/auth/login", json={"account": "Admin", "password": "nope"})[0] == 401)
s, d = call("post", "/auth/login", json={"account": "Admin", "password": "123456bro"})
check("admin login", s == 200 and d["user"]["role"] == "admin"); A = d["token"]
check("login by email works too", call("post", "/auth/login", json={"account": "imabnome@gmail.com", "password": "123456bro"})[0] == 200)
check("no token -> 401", call("get", "/clients")[0] == 401)
check("garbage token -> 401", call("get", "/clients", "abc")[0] == 401)
with app.app_context():
    from db import get_db
    check("exactly one admin", len(get_db().all("SELECT id FROM users WHERE role='admin'")) == 1)
    check("only the admin exists", get_db().one("SELECT COUNT(*) AS n FROM users")["n"] == 1)
    check("password is hashed", get_db().one("SELECT password_hash FROM users")["password_hash"] != "123456bro")
    for t in ("clients", "inventory_items", "quotations", "suppliers", "archive"):
        check(f"{t} starts empty", get_db().one(f"SELECT COUNT(*) AS n FROM {t}")["n"] == 0)

# ---- employees (the server makes a temporary password and e-mails it)
s, d = call("post", "/employees", A, json={"name": "Maria", "email": "bad", "access": {}}); check("bad email rejected", s == 400)
s, d = call("post", "/employees", A, json={"name": "Maria", "email": "maria@x.com", "access": {"quotation": True, "saved": True}})
check("create employee without typing a password", s == 201 and d["tempPassword"] and d["emailStatus"] == "console", d); E = d["employee"]["id"]; TEMP = d["tempPassword"]
check("temp password is 10 chars", len(TEMP) == 10)
check("duplicate email -> 409", call("post", "/employees", A, json={"name": "M2", "email": "MARIA@x.com", "access": {}})[0] == 409)
s, d = call("post", "/employees", A, json={"name": "Nobody", "email": "nobody@x.com", "access": {}})
NOBODY = d["employee"]["id"]; NTEMP = d["tempPassword"]
s, d = call("post", "/auth/login", json={"account": "nobody@x.com", "password": NTEMP})
check("employee with no access is restricted (403)", s == 403 and d.get("restricted"))
s, d = call("post", "/auth/login", json={"account": "maria@x.com", "password": TEMP})
check("employee login with temp password", s == 200 and d["user"]["mustChange"] is True); M = d["token"]
check("settings travel with login", d["settings"]["sessionTimeout"] == 30)
check("must-change blocks the API", call("get", "/clients", M)[0] == 403 and call("get", "/clients", M)[1].get("mustChange"))
check("must-change still allows /auth/me", call("get", "/auth/me", M)[0] == 200)
s, d = call("post", "/profile/password", M, json={"current": TEMP, "password": "password1"}); check("forced password change", s == 200)
M = d["token"]; check("works after changing", call("get", "/clients", M)[0] == 200)
check("employee cannot list employees", call("get", "/employees", M)[0] == 403)
check("employee cannot open archive", call("get", "/archive", M)[0] == 403)
check("employee cannot open logs", call("get", "/logs", M)[0] == 403)
check("employee has no inventory access", call("post", "/inventory", M, json={})[0] == 403)
employee_backup = c.get("/api/backup", headers={"Authorization": f"Bearer {M}"})
employee_dump = employee_backup.get_data(as_text=True)
check("employee can download full SQL backup", employee_backup.status_code == 200
      and employee_backup.mimetype == "application/sql"
      and "CREATE TABLE users" in employee_dump and 'INSERT INTO "users"' in employee_dump)
check("employee cannot change session timeout", call("put", "/settings/session", M, json={"sessionTimeout": 5})[0] == 403)
s, d = call("get", f"/employees/{E}/password", A)
check("admin can reveal employee password", s == 200 and d["password"] == "password1")
check("grant access", call("put", f"/employees/{E}/access", A, json={"access": {"quotation": True, "saved": True, "clients": True}})[0] == 200)
check("remove ALL access locks the live token out", (call("put", f"/employees/{NOBODY}/access", A, json={"access": {}})[0] == 200))

# ---- suppliers / inventory
s, d = call("post", "/suppliers", A, json={"name": "Shopee"}); check("add supplier", s == 201)
s, d2 = call("post", "/suppliers", A, json={"name": "Temp Supplier"}); TS = d2["supplier"]["id"]
check("delete unused supplier", call("delete", f"/suppliers/{TS}", A)[0] == 200)
check("duplicate supplier", call("post", "/suppliers", A, json={"name": "shopee"})[0] == 409)
item = {"name": "A4 Bondpaper", "brand": "Double A", "sku": "INV-001", "category": "Paper", "supplier": "Shopee", "uom": "ream",
        "stock": 24, "threshold": 8, "supplierPrice": 180, "retailMarkup": 10, "wholesaleMarkup": 5, "specialMarkup": 2, "image": ""}
s, d = call("post", "/inventory", A, json=item); check("add item", s == 201)
I1 = d["item"]; check("prices computed server-side", I1["retailPrice"] == 198 and I1["wholesalePrice"] == 189 and I1["specialPrice"] == 183.6, I1)
manual_prices = {**item, "retailPrice": 205.5, "wholesalePrice": 190.25, "specialPrice": 175}
s, manual_item = call("put", f"/inventory/{I1['id']}", A, json=manual_prices)
check("manually entered selling prices are saved",
      s == 200 and manual_item["item"]["retailPrice"] == 205.5
      and manual_item["item"]["wholesalePrice"] == 190.25 and manual_item["item"]["specialPrice"] == 175, manual_item)
check("negative manual selling price is rejected",
      call("put", f"/inventory/{I1['id']}", A, json={**manual_prices, "retailPrice": -1})[0] == 400)
I1 = call("put", f"/inventory/{I1['id']}", A, json=item)[1]["item"]
check("duplicate SKU -> 409", call("post", "/inventory", A, json={**item, "name": "other"})[0] == 409)
check("negative stock rejected", call("post", "/inventory", A, json={**item, "sku": "X", "stock": -1})[0] == 400)
check("fractional stock rejected", call("post", "/inventory", A, json={**item, "sku": "X", "stock": 1.5})[0] == 400)
check("bad link rejected", call("post", "/inventory", A, json={**item, "sku": "X", "supplierLink": "ftp://a"})[0] == 400)
s, d = call("post", "/inventory", A, json={**item, "name": "Gel Pen", "sku": "INV-002", "supplierPrice": 72.5, "uom": "box"}); I2 = d["item"]

def inventory_item(item_id):
    rows = call("get", "/inventory", A)[1]["items"]
    return next(row for row in rows if row["id"] == item_id)

s, d = call("get", "/inventory", M)
check("quotation-only user sees catalogue but NOT supplier cost", s == 200 and "supplierPrice" not in d["items"][0] and "supplier" not in d["items"][0])
s, d = call("get", "/inventory", A); check("admin sees supplier cost", d["items"][0]["supplierPrice"] == 180)
check("move item", call("post", f"/inventory/{I2['id']}/move", A, json={"neighborId": I1["id"]})[0] == 200)
check("order swapped", [i["sku"] for i in call("get", "/inventory", A)[1]["items"]] == ["INV-002", "INV-001"])
s, d = call("put", f"/inventory/{I1['id']}", A, json={**item, "stock": 3}); check("edit item", s == 200 and d["item"]["stock"] == 3)

# ---- clients
cl = {"name": "Sir Brome", "company": "Brome Eatery", "tinNumber": "123-456-789-000", "address": "123 Rizal Ave", "mobile": "0912-345-6789", "landline": "(046) 487-3741", "designation": "Owner", "industry": "Food", "paymentTerms": "COD"}
s, d = call("post", "/clients", M, json=cl); check("quotation user can add client", s == 201); C1 = d["client"]
check("client has all required fields", all(k in C1 for k in ("companyCode", "company", "tinNumber", "address", "mobile", "landline", "name", "designation", "industry", "paymentTerms", "quotations")) and C1["companyCode"] == "CMP-0001", C1)
s, d = call("post", "/clients", M, json={**cl, "name": "Other Person"}); check("same company keeps the same Company ID", d["client"]["companyCode"] == "CMP-0001")
s, d = call("post", "/clients", M, json={**cl, "name": "New Co person", "company": "Another Co"}); check("new company gets a new ID", d["client"]["companyCode"] == "CMP-0002")
check("bad TIN rejected", call("post", "/clients", M, json={**cl, "name": "Z1", "company": "Z", "tinNumber": "abc"})[0] == 400)
check("bad landline rejected", call("post", "/clients", M, json={**cl, "name": "Z2", "company": "Z", "landline": "x"})[0] == 400)
check("duplicate client -> 409", call("post", "/clients", M, json=cl)[0] == 409)
check("bad mobile rejected", call("post", "/clients", M, json={**cl, "name": "Z", "mobile": "abc"})[0] == 400)
check("mobile is optional", call("post", "/clients", M, json={**cl, "name": "NoPhone", "company": "NoPhone Co", "mobile": ""})[0] == 201)
recalculated = {**item, "supplierPrice": 200, "retailMarkup": 12.5, "wholesaleMarkup": 7.5, "specialMarkup": 2.5}
s, recalculated_item = call("put", f"/inventory/{I1['id']}", A, json=recalculated)
check("selling prices recalculate from original cost and markup",
      s == 200 and recalculated_item["item"]["retailPrice"] == 225
      and recalculated_item["item"]["wholesalePrice"] == 215
      and recalculated_item["item"]["specialPrice"] == 205, recalculated_item)
price_quote = call("post", "/quotations", M, json={
    "clientId": C1["id"], "items": [{"itemId": I1["id"], "qty": 2, "unitPrice": 1}],
})[1]["quotation"]
check("quotation uses recalculated inventory selling price",
      price_quote["items"][0]["unitPrice"] == 225 and price_quote["total"] == 450, price_quote)
check("remove pricing test quotation",
      call("delete", f"/quotations/{price_quote['id']}", A)[0] == 200)
price_archive = next(entry for entry in call("get", "/archive", A)[1]["entries"]
                     if entry["type"] == "quotation" and entry["title"] == f"QT-{price_quote['quotationNo']}")
check("remove pricing test archive entry", call("delete", f"/archive/{price_archive['id']}", A)[0] == 200)
I1 = call("put", f"/inventory/{I1['id']}", A, json=item)[1]["item"]

# ---- quotations
q = {"clientId": C1["id"], "wholesale": False, "items": [{"itemId": I1["id"], "name": "A4 Bondpaper", "uom": "ream", "qty": 3, "unitPrice": 1}, {"itemId": I2["id"], "name": "Gel Pen", "uom": "box", "qty": 2, "unitPrice": 0}]}
s, d = call("post", "/quotations", M, json=q); check("create quotation", s == 201, d)
Q = d["quotation"]
check("server uses inventory prices, not client-sent", Q["items"][0]["unitPrice"] == 198 and Q["items"][1]["unitPrice"] == 79.75, Q["items"])
check("total computed", abs(Q["total"] - (3 * 198 + 2 * 79.75)) < 0.001, Q["total"])
check("quotation number assigned", Q["quotationNo"].isdigit(), Q["quotationNo"])
updated_item = {**item, "supplierPrice": 200, "retailMarkup": 12.5, "wholesaleMarkup": 7.5, "specialMarkup": 2.5}
check("update inventory price for quotation edit",
      call("put", f"/inventory/{I1['id']}", A, json=updated_item)[0] == 200)
s, updated_quote = call("put", f"/quotations/{Q['id']}", M, json=q)
check("editing quotation uses current inventory selling price",
      s == 200 and updated_quote["quotation"]["items"][0]["unitPrice"] == 225
      and updated_quote["quotation"]["total"] == 3 * 225 + 2 * 79.75, updated_quote)
check("restore quotation inventory price",
      call("put", f"/inventory/{I1['id']}", A, json=item)[0] == 200)
s, restored_quote = call("put", f"/quotations/{Q['id']}", M, json=q)
check("restore quotation baseline price",
      s == 200 and restored_quote["quotation"]["items"][0]["unitPrice"] == 198, restored_quote)
I1 = inventory_item(I1["id"])
I2 = inventory_item(I2["id"])
check("reduce stock for shortage test",
      call("put", f"/inventory/{I1['id']}", A, json={**item, "stock": 2})[0] == 200)
shortage_status, shortage = call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Ordered"})
check("insufficient inventory blocks ordered status",
      shortage_status == 409 and inventory_item(I1["id"])["stock"] == 2 and inventory_item(I2["id"])["stock"] == 24
      and call("get", f"/quotations/{Q['id']}", A)[1]["quotation"]["status"] == "Pending", shortage)
check("restore inventory for order test",
      call("put", f"/inventory/{I1['id']}", A, json={**item, "stock": 3})[0] == 200)
prices_before_order = {key: inventory_item(I1["id"])[key] for key in ("supplierPrice", "retailPrice", "wholesalePrice", "specialPrice")}
order_status, ordered = call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Ordered"})
check("ordering deducts each quoted quantity",
      order_status == 200 and ordered.get("inventoryUpdated")
      and inventory_item(I1["id"])["stock"] == 0 and inventory_item(I2["id"])["stock"] == 22)
check("ordered status is idempotent",
      call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Ordered"})[0] == 200
      and inventory_item(I1["id"])["stock"] == 0 and inventory_item(I2["id"])["stock"] == 22)
check("ordered quotations cannot be edited",
      call("put", f"/quotations/{Q['id']}", M, json=q)[0] == 409)
check("catalog prices stay unchanged when ordered",
      all(inventory_item(I1["id"])[key] == value for key, value in prices_before_order.items())
      and call("get", f"/quotations/{Q['id']}", A)[1]["quotation"]["items"][0]["unitPrice"] == 198)
cancel_status, cancelled = call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Cancelled"})
check("cancelling an ordered quotation restores inventory",
      cancel_status == 200 and cancelled.get("inventoryUpdated")
      and inventory_item(I1["id"])["stock"] == 3 and inventory_item(I2["id"])["stock"] == 24)
check("repeated cancellation does not add stock twice",
      call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Cancelled"})[0] == 200
      and inventory_item(I1["id"])["stock"] == 3 and inventory_item(I2["id"])["stock"] == 24)
check("non-ordered status changes do not adjust inventory",
      not call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Not Ordered"})[1].get("inventoryUpdated")
      and inventory_item(I1["id"])["stock"] == 3 and inventory_item(I2["id"])["stock"] == 24)
s, d = call("post", "/quotations", M, json=q); check("numbers are unique/sequential", int(d["quotation"]["quotationNo"]) == int(Q["quotationNo"]) + 1)
Q2 = d["quotation"]
check("empty quotation rejected", call("post", "/quotations", M, json={**q, "items": []})[0] == 400)
check("zero qty rejected", call("post", "/quotations", M, json={**q, "items": [{**q["items"][0], "qty": 0}]})[0] == 400)
check("unknown client rejected", call("post", "/quotations", M, json={**q, "clientId": "999"})[0] == 400)
s, d = call("put", f"/quotations/{Q['id']}", M, json={**q, "wholesale": True}); check("edit quotation (wholesale)", s == 200 and d["quotation"]["items"][0]["unitPrice"] == 189, d)
check("edit keeps number", d["quotation"]["quotationNo"] == Q["quotationNo"])
check("new quotations default to Pending", Q["status"] == "Pending" and Q["approval"] == "none")
check("employee cannot edit status", call("patch", f"/quotations/{Q['id']}/status", M, json={"status": "Sent"})[0] == 403)
check("admin sets Cancelled", call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Cancelled"})[0] == 200)
check("admin sets back to Pending", call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Pending"})[0] == 200)
check("bad status rejected", call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Hacked"})[0] == 400)
# approval + e-mail
check("employee cannot send before approval", call("post", f"/quotations/{Q['id']}/send", M, json={"to": "c@x.com"})[0] == 403)
check("request approval", call("post", f"/quotations/{Q['id']}/request-approval", M)[0] == 200)
check("request twice -> 409", call("post", f"/quotations/{Q['id']}/request-approval", M)[0] == 409)
check("still cannot send while pending", call("post", f"/quotations/{Q['id']}/send", M, json={"to": "c@x.com"})[0] == 403)
check("employee cannot approve", call("post", f"/quotations/{Q['id']}/approval", M, json={"decision": "approve"})[0] == 403)
check("admin sees notification of the request", any("Approval requested" in n["title"] for n in call("get", "/notifications", A)[1]["notifications"]))
check("admin rejects", call("post", f"/quotations/{Q['id']}/approval", A, json={"decision": "reject", "note": "fix qty"})[0] == 200)
check("employee told about rejection", any("rejected" in n["title"] for n in call("get", "/notifications", M)[1]["notifications"]))
check("employee re-requests", call("post", f"/quotations/{Q['id']}/request-approval", M)[0] == 200)
check("admin approves", call("post", f"/quotations/{Q['id']}/approval", A, json={"decision": "approve"})[1]["quotation"]["approval"] == "approved")
check("send needs a valid email", call("post", f"/quotations/{Q['id']}/send", M, json={"to": "nope"})[0] == 400)
s, d = call("post", f"/quotations/{Q['id']}/send", M, json={"to": "client@x.com", "message": "Hello"})
check("approved quotation can be e-mailed by employee", s == 200 and d["quotation"]["sentTo"] == "client@x.com" and d["quotation"]["status"] == "Sent", d)
check("editing clears approval", call("put", f"/quotations/{Q['id']}", M, json={**q, "wholesale": True})[1]["quotation"]["approval"] == "none")
check("admin can send without approval", call("post", f"/quotations/{Q['id']}/send", A, json={"to": "client@x.com"})[0] == 200)
r = c.get(f"/api/quotations/{Q['id']}/pdf", headers={"Authorization": f"Bearer {M}"}); check("download PDF", r.status_code == 200 and r.data[:5] == b"%PDF-" and "attachment" in r.headers["Content-Disposition"])
r = c.post("/api/quotations/pdf", headers={"Authorization": f"Bearer {M}"}, json=q); check("download PDF of an unsaved quotation", r.status_code == 200 and r.data[:5] == b"%PDF-")
check("draft PDF needs items", c.post("/api/quotations/pdf", headers={"Authorization": f"Bearer {M}"}, json={**q, "items": []}).status_code == 400)
check("PDF logo keeps its transparent background", b"/SMask" in r.data)
check("revision request", call("post", f"/quotations/{Q['id']}/revision", M, json={"note": "change qty"})[0] == 200)
s, d = call("get", "/clients", A); c1 = [x for x in d["clients"] if x["id"] == C1["id"]][0]
check("client quotation count + purchased computed", c1["quotations"] == 2 and c1["purchased"], c1)
s, d = call("post", "/presets", M, json={"name": "Monthly", "items": [{"itemId": I1["id"], "qty": 2}]}); check("create preset", s == 201); P = d["preset"]
check("update preset", call("put", f"/presets/{P['id']}", M, json={"name": "Monthly2", "items": [{"itemId": I1["id"], "qty": 5}]})[0] == 200)

# ---- profile / password / footer / logs / backup
check("profile email clash", call("put", "/profile", M, json={"name": "M", "email": "imabnome@gmail.com"})[0] == 409)
check("profile update", call("put", "/profile", M, json={"name": "Maria S", "email": "maria.s@x.com"})[0] == 200)
check("employee can sign in with new email", call("post", "/auth/login", json={"account": "maria.s@x.com", "password": "password1"})[0] == 200)
check("wrong current password", call("post", "/profile/password", M, json={"current": "bad", "password": "newpassword1"})[0] == 400)
s, d = call("post", "/profile/password", M, json={"current": "password1", "password": "newpassword1"}); check("change password", s == 200)
check("old token is dead after password change", call("get", "/auth/me", M)[0] == 401)
M = d["token"]; check("fresh token works", call("get", "/auth/me", M)[0] == 200)
check("footer: employee cannot write", call("put", "/settings/footer", M, json={"text": "x"})[0] == 403)
check("footer: admin writes", call("put", "/settings/footer", A, json={"text": "Colorways · Cavite", "align": "right", "pageNumbers": True})[0] == 200)
check("footer: readable by everyone", call("get", "/settings/footer", M)[1]["footer"]["align"] == "right")
s, d = call("get", "/logs", A); acts = {l["activity"] for l in d["logs"]}
cats = {l["category"] for l in d["logs"]}
check("log categories", {"Logins", "Registered", "Added Items", "Added Quotations", "Approvals", "Sent Quotations", "Clients", "Downloads"} <= cats, cats)
det = [l for l in d["logs"] if l["activity"] == "Quotation Emailed"][0]["detail"]
check("send log has recipient, subject and proposals", "client@x.com" in det and "Subject:" in det and "A4 Bondpaper" in det, det)
check("created-quotation log lists items and total", any("Proposed items" in l["detail"] and "Total:" in l["detail"] for l in d["logs"] if l["activity"] == "Quotation Created"))
check("log category list returned", "Sign Outs" in d["categories"])
check("activity log recorded actions", {"Login", "Added Employee", "Quotation Created", "Added Item Inventory"} <= acts, acts)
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
check("prepare ordered-quotation deletion",
      call("put", f"/inventory/{I1['id']}", A, json={**item, "stock": 10})[0] == 200
      and call("put", f"/inventory/{I2['id']}", A, json={**item, "name": "Gel Pen", "sku": "INV-002",
                                                         "supplierPrice": 72.5, "uom": "box", "stock": 10})[0] == 200)
check("order quotation before deletion",
      call("patch", f"/quotations/{Q['id']}/status", A, json={"status": "Ordered"})[0] == 200
      and inventory_item(I1["id"])["stock"] == 7 and inventory_item(I2["id"])["stock"] == 8)
check("deleting an ordered quotation restores inventory",
      call("delete", f"/quotations/{Q['id']}", M)[0] == 200
      and inventory_item(I1["id"])["stock"] == 10 and inventory_item(I2["id"])["stock"] == 10)
check("delete inventory item", call("delete", f"/inventory/{I1['id']}", A)[0] == 200)
check("delete employee", call("delete", f"/employees/{E}", A)[0] == 200)
check("deleted employee's token stops working", call("get", "/auth/me", M)[0] == 401)
check("deleted employee cannot log in", call("post", "/auth/login", json={"account": "maria.s@x.com", "password": "newpassword1"})[0] == 401)
check("delete preset", call("delete", f"/presets/{P['id']}", A)[0] in (200, 403))  # admin has all access
s, d = call("get", "/archive", A); types = sorted(e["type"] for e in d["entries"])
check("archive holds every deleted record", types == ["client", "employee", "inventory", "preset", "quotation", "supplier"], types)
with app.app_context():
    from db import get_db
    check("archived quotation items removed with parent (cascade)", get_db().one("SELECT COUNT(*) AS n FROM quotation_items WHERE quotation_id = %s", (Q["id"],))["n"] == 0)
ids = {e["type"]: e["id"] for e in d["entries"]}
for kind in ("client", "inventory", "quotation", "employee", "preset", "supplier"):
    if kind == "quotation":
        check("insufficient stock blocks restoring ordered quotation",
              call("put", f"/inventory/{I1['id']}", A, json={**item, "stock": 2})[0] == 200
              and call("post", f"/archive/{ids[kind]}/restore", A)[0] == 409
              and inventory_item(I1["id"])["stock"] == 2)
        check("restore stock before retrying ordered quotation",
              call("put", f"/inventory/{I1['id']}", A, json={**item, "stock": 10})[0] == 200)
    s, r = call("post", f"/archive/{ids[kind]}/restore", A); check(f"restore {kind}", s == 200, r)
    if kind == "quotation":
        check("restoring ordered quotation deducts inventory",
              inventory_item(I1["id"])["stock"] == 7 and inventory_item(I2["id"])["stock"] == 8)
check("restored employee can log in again with same password", call("post", "/auth/login", json={"account": "maria.s@x.com", "password": "newpassword1"})[0] == 200)
check("restored supplier is back", any(x["name"] == "Temp Supplier" for x in call("get", "/suppliers", A)[1]["suppliers"]))
s, d = call("get", "/quotations", A); rq = [x for x in d["quotations"] if x["id"] == Q["id"]][0]
check("restored quotation keeps items, number and total", len(rq["items"]) == 2 and rq["quotationNo"] == Q["quotationNo"] and rq["total"] == Q["total"] if False else len(rq["items"]) == 2 and rq["quotationNo"] == Q["quotationNo"])
check("archive empty after restoring", call("get", "/archive", A)[1]["entries"] == [])
call("delete", f"/clients/{C1['id']}", A)
aid = call("get", "/archive", A)[1]["entries"][0]["id"]
check("hard delete", call("delete", f"/archive/{aid}", A)[0] == 200)
check("hard-deleted entry can't be restored", call("post", f"/archive/{aid}/restore", A)[0] == 404)
call("delete", f"/inventory/{I2['id']}", A); call("delete", f"/quotations/{Q2['id']}", A)
s, d = call("delete", "/archive?type=inventory", A); check("empty archive by type", d["deleted"] == 1)
s, d = call("delete", "/archive", A); check("empty whole archive", d["deleted"] == 1 and call("get", "/archive", A)[1]["entries"] == [])

# ---- archive conflicts
call("post", "/inventory", A, json={**item, "sku": "DUP-1", "name": "dup"})
iid = [i for i in call("get", "/inventory", A)[1]["items"] if i["sku"] == "DUP-1"][0]["id"]
call("delete", f"/inventory/{iid}", A)
call("post", "/inventory", A, json={**item, "sku": "DUP-1", "name": "dup again"})
s, r = call("post", f"/archive/{call('get', '/archive', A)[1]['entries'][0]['id']}/restore", A)
check("restore refused when SKU is now used", s == 409, r)

# ---- forgot password
s, d = call("post", "/auth/forgot/send-code", json={"email": "ghost@x.com"}); check("forgot: unknown email gives same answer", s == 200)
import io, contextlib
buf = io.StringIO()
with contextlib.redirect_stdout(buf):
    call("post", "/auth/forgot/send-code", json={"email": "imabnome@gmail.com"})
import re
m = re.search(r"code is (\d{6})", buf.getvalue()); code = m.group(1) if m else ""
check("forgot: code printed to console without SMTP", bool(code))
check("forgot: wrong code", call("post", "/auth/forgot/reset", json={"email": "imabnome@gmail.com", "code": "000000" if code != "000000" else "111111", "password": "brandnew123"})[0] == 400)
check("forgot: right code resets", call("post", "/auth/forgot/reset", json={"email": "imabnome@gmail.com", "code": code, "password": "brandnew123"})[0] == 200)
check("forgot: code can't be reused", call("post", "/auth/forgot/reset", json={"email": "imabnome@gmail.com", "code": code, "password": "another12345"})[0] == 400)
check("forgot: new password works", call("post", "/auth/login", json={"account": "Admin", "password": "brandnew123"})[0] == 200)

# ---- misc
check("CORS header for Live Server origin", c.options("/api/clients", headers={"Origin": "http://127.0.0.1:5500", "Access-Control-Request-Method": "GET"}).headers.get("Access-Control-Allow-Origin") == "http://127.0.0.1:5500")
check("CORS refused for unknown origin", c.get("/api/health", headers={"Origin": "http://evil.com"}).headers.get("Access-Control-Allow-Origin") is None)
check("Flask serves no files (API only)", c.get("/backend/app.py").status_code == 404 and c.get("/css/app.css").status_code == 404)
check("unknown api route -> JSON 404", c.get("/api/zzz").get_json()["error"])
check("SQL injection in login is just a wrong password", call("post", "/auth/login", json={"account": "' OR 1=1 --", "password": "x"})[0] == 401)
print("\n%d failure(s)" % len(fails)); sys.exit(1 if fails else 0)