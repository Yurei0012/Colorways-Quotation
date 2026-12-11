"""Low-stock notification transitions and recipient checks."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))

from app import create_app
from auth_flow import call_with_login

app = create_app({
    "DB_ENGINE": "sqlite",
    "SQLITE_PATH": ":memory:",
    "SECRET_KEY": "low-stock-test",
    "MAIL_ENABLED": False,
    "ADMIN_EMAIL": "low-stock-admin@example.test",
    "ADMIN_PASSWORD": "low-stock-test-admin-password",
})
client = app.test_client()
fails = []


def check(name, condition, detail=""):
    print(("PASS " if condition else "FAIL ") + name + ("" if condition else f" -> {detail}"))
    if not condition:
        fails.append(name)


def call(method, path, token=None, **kwargs):
    return call_with_login(client, method, path, token, **kwargs)


admin_login = call("post", "/auth/login", json={
    "account": "Admin", "password": "low-stock-test-admin-password",
})[1]
admin = admin_login["token"]

def make_employee(email, access):
    status, data = call("post", "/employees", admin, json={"name": "QA Employee", "email": email, "access": access})
    check(f"create {email}", status == 201, data)
    login_status, login_data = call("post", "/auth/login", json={
        "account": email, "password": data.get("tempPassword", ""),
    })
    check(f"login {email}", login_status == 200)
    token = login_data.get("token", "")
    change_status, change_data = call("post", "/profile/password", token, json={
        "current": data.get("tempPassword", ""), "password": "Qatest!Pass123",
    })
    check(f"complete first login for {email}", change_status == 200)
    return change_data.get("token", "")


inventory_employee = make_employee("inventory@example.test", {"inventory": True})
other_employee = make_employee("other@example.test", {"quotation": True})

supplier_status, _ = call("post", "/suppliers", admin, json={"name": "QA Alerts"})
check("create supplier for alert item", supplier_status == 201)
item_data = {
    "name": "QA Threshold Item", "sku": "QA-ALERT-1", "category": "QA", "supplier": "QA Alerts",
    "uom": "unit", "stock": 3, "threshold": 3, "supplierPrice": 1,
    "retailMarkup": 10, "wholesaleMarkup": 5, "specialMarkup": 2,
}
item_status, item_result = call("post", "/inventory", admin, json=item_data)
check("create item at low-stock threshold", item_status == 201, item_result)
item_id = item_result.get("item", {}).get("id")


def titles(token):
    return call("get", "/notifications", token)[1].get("notifications", [])


def count_title(token, prefix):
    return sum(notification["title"].startswith(prefix) for notification in titles(token))


check("threshold crossing alerts administrators", count_title(admin, "Low stock: QA Threshold Item") == 1)
check("threshold crossing alerts inventory employees",
      count_title(inventory_employee, "Low stock: QA Threshold Item") == 1)
alert = next((notification for notification in titles(admin)
              if notification["title"] == "Low stock: QA Threshold Item"), None)
check("stock alerts link to their affected inventory item",
      alert is not None
      and alert["link"] == f"inventory.php?highlightType=inventory&highlightId={item_id}")
check("employees without Inventory access do not receive stock alerts",
      count_title(other_employee, "Low stock: QA Threshold Item") == 0)
check("repeated bell refresh does not duplicate low-stock alerts",
      count_title(admin, "Low stock: QA Threshold Item") == 1)

status, _ = call("put", f"/inventory/{item_id}", admin, json={**item_data, "stock": 0})
check("set item out of stock", status == 200)
check("low-to-out transition sends one out-of-stock alert",
      count_title(admin, "Out of stock: QA Threshold Item") == 1
      and count_title(inventory_employee, "Out of stock: QA Threshold Item") == 1)
check("repeated out-of-stock refresh does not duplicate alert",
      count_title(admin, "Out of stock: QA Threshold Item") == 1)

status, _ = call("put", f"/inventory/{item_id}", admin, json={**item_data, "stock": 4})
check("restock above threshold", status == 200)
titles(admin)
status, _ = call("put", f"/inventory/{item_id}", admin, json={**item_data, "stock": 3})
check("restocked item crossing threshold alerts again",
      status == 200 and count_title(admin, "Low stock: QA Threshold Item") == 2)

status, _ = call("put", f"/inventory/{item_id}", admin, json={**item_data, "stock": 0})
check("out-of-stock alert repeats after restock",
      status == 200 and count_title(admin, "Out of stock: QA Threshold Item") == 2)

print(f"\n{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
