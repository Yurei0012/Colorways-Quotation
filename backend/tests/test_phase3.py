"""Phase 3 promotion and bundle checks."""
import os
import sqlite3
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))

from app import create_app
from auth_flow import call_with_login

fails = []


def check(name, condition, detail=""):
    print(("PASS " if condition else "FAIL ") + name + ("" if condition else f" -> {detail}"))
    if not condition:
        fails.append(name)


def call(client, method, path, token=None, **kwargs):
    return call_with_login(client, method, path, token, **kwargs)


with tempfile.TemporaryDirectory() as folder:
    app = create_app({
        "DB_ENGINE": "sqlite",
        "SQLITE_PATH": os.path.join(folder, "phase3.sqlite"),
        "SECRET_KEY": "phase3-test",
        "MAIL_ENABLED": False,
        "ADMIN_PASSWORD": "test-only-admin-password",
    })
    client = app.test_client()
    _, login = call(client, "post", "/auth/login", json={
        "account": "Admin",
        "password": "test-only-admin-password",
    })
    token = login["token"]
    call(client, "post", "/suppliers", token, json={"name": "Phase 3 Supplier"})
    _, item_result = call(client, "post", "/inventory", token, json={
        "name": "Phase 3 Item",
        "brand": "",
        "category": "Office Supplies",
        "supplier": "Phase 3 Supplier",
        "uom": "pc",
        "stock": 20,
        "threshold": 2,
        "supplierPrice": 100,
        "retailMarkup": 10,
        "wholesaleMarkup": 5,
        "specialMarkup": 2,
    })
    item = item_result["item"]
    _, client_result = call(client, "post", "/clients", token, json={
        "name": "Phase Three Contact",
        "company": "Phase 3 Company",
        "address": "123 Test Street",
    })
    client_record = client_result["client"]

    percentage_payload = {
        "name": "Ten Percent",
        "kind": "discount",
        "discountType": "percentage",
        "discountValue": 10,
        "triggerType": "manual",
        "stackable": True,
    }
    status, percentage = call(client, "post", "/promotions", token, json=percentage_payload)
    check("promotion created", status == 201, percentage)
    percentage_id = percentage["promotion"]["id"]

    bundle_payload = {
        "name": "Two Item Bundle",
        "kind": "bundle",
        "discountType": "fixed",
        "discountValue": 50,
        "triggerType": "manual",
        "stackable": True,
        "items": [{"itemId": item["id"], "quantity": 2}],
    }
    status, bundle = call(client, "post", "/promotions", token, json=bundle_payload)
    check("bundle created", status == 201, bundle)
    bundle_id = bundle["promotion"]["id"]

    quote_payload = {
        "clientId": client_record["id"],
        "promotionIds": [percentage_id, bundle_id],
        "items": [{"itemId": item["id"], "name": item["name"], "qty": 2, "unitPrice": 1}],
    }
    preview_status, preview = call(client, "post", "/promotions/preview", token, json=quote_payload)
    check("promotion preview is backend-calculated",
          preview_status == 200 and preview["subtotal"] == 220
          and preview["discount"] == 72 and preview["total"] == 148, preview)

    quote_status, quote = call(client, "post", "/quotations", token, json=quote_payload)
    check("quotation stores applied promotion snapshot",
          quote_status == 201 and len(quote["quotation"]["promotions"]) == 2
          and quote["quotation"]["total"] == 148, quote)
    quotation = quote["quotation"]

    update_status, _ = call(client, "put", f"/promotions/{percentage_id}", token, json={
        **percentage_payload,
        "discountValue": 20,
    })
    check("promotion updated", update_status == 200)
    _, reloaded = call(client, "get", f"/quotations/{quotation['id']}", token)
    check("historical quotation is unaffected by promotion edits",
          reloaded["quotation"]["promotions"][0]["discountValue"] == 10
          and reloaded["quotation"]["total"] == 148, reloaded)

    excessive_status, excessive = call(client, "post", "/promotions", token, json={
        **percentage_payload,
        "name": "Excessive",
        "discountValue": 90,
    })
    check("excessive percentage rejected", excessive_status == 400, excessive)

    template_status, template = call(client, "post", "/promotions", token, json={
        **percentage_payload,
        "name": "Reusable Template",
        "isTemplate": True,
        "active": False,
    })
    check("template created", template_status == 201)
    duplicate_status, duplicate = call(
        client,
        "post",
        f"/promotions/{template['promotion']['id']}/duplicate",
        token,
        json={},
    )
    check("template can be duplicated", duplicate_status == 201
          and duplicate["promotion"]["name"] == "Reusable Template Copy", duplicate)

    delete_status, _ = call(client, "delete", f"/promotions/{percentage_id}", token)
    check("promotion deleted", delete_status == 200)
    _, historical = call(client, "get", f"/quotations/{quotation['id']}", token)
    check("deleted promotion does not alter historical snapshot",
          historical["quotation"]["promotions"][0]["promotionId"] == percentage_id
          and historical["quotation"]["total"] == 148, historical)

    with app.app_context():
        from db import get_db
        from security import hash_password
        stamp = "2026-01-01 00:00:00"
        db = get_db()
        employee_id = db.run(
            "INSERT INTO users (role, account, name, email, password_hash, access_quotation, "
            "access_inventory, access_saved, access_clients, access_settings, created_at, updated_at) "
            "VALUES (%s, %s, %s, %s, %s, 1, 0, 0, 0, 0, %s, %s)",
            ("employee", "phase3@x.test", "Phase 3 Employee", "phase3@x.test",
             hash_password("Phase3-password!"), stamp, stamp),
        )
        db.commit()
    _, employee_login = call(client, "post", "/auth/login", json={
        "account": "phase3@x.test",
        "password": "Phase3-password!",
    })
    employee_token = employee_login["token"]
    employee_status, employee_quote = call(client, "post", "/quotations", employee_token, json={
        **quote_payload,
        "promotionIds": [bundle_id, duplicate["promotion"]["id"]],
    })
    check("employee cannot stack multiple promotions", employee_status == 409, employee_quote)

with tempfile.TemporaryDirectory() as folder:
    database_path = os.path.join(folder, "phase3-migration.sqlite")
    config = {
        "DB_ENGINE": "sqlite",
        "SQLITE_PATH": database_path,
        "SECRET_KEY": "phase3-migration-test",
        "MAIL_ENABLED": False,
        "ADMIN_PASSWORD": "test-only-admin-password",
    }
    create_app(config)
    raw = sqlite3.connect(database_path)
    raw.execute("DROP TABLE promotion_items")
    raw.execute("DROP TABLE promotions")
    raw.execute("ALTER TABLE quotations DROP COLUMN subtotal")
    raw.execute("ALTER TABLE quotations DROP COLUMN discount_total")
    raw.execute("ALTER TABLE quotations DROP COLUMN promotion_snapshot")
    raw.commit()
    raw.close()
    create_app(config)
    raw = sqlite3.connect(database_path)
    tables = {row[0] for row in raw.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    quotation_columns = {row[1] for row in raw.execute("PRAGMA table_info(quotations)")}
    raw.close()
    check("promotion tables are created on existing databases",
          {"promotions", "promotion_items"} <= tables)
    check("quotation promotion columns are migrated",
          {"subtotal", "discount_total", "promotion_snapshot"} <= quotation_columns)

print(f"{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
