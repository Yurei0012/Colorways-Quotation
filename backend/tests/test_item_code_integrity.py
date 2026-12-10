"""Focused item-code integrity checks: concurrency, prefix collisions and never-reuse."""
import os
import sqlite3
import sys
import tempfile
import threading

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))

from app import create_app
from auth_flow import call_with_login

fails = []


def check(name, condition, detail=""):
    print(("PASS " if condition else "FAIL ") + name + ("" if condition else f" -> {detail}"))
    if not condition:
        fails.append(name)


def call(client, method, path, token, **kwargs):
    return call_with_login(client, method, path, token, **kwargs)


with tempfile.TemporaryDirectory() as folder:
    database_path = os.path.join(folder, "item-code.sqlite")
    app = create_app({
        "DB_ENGINE": "sqlite",
        "SQLITE_PATH": database_path,
        "SECRET_KEY": "item-code-test",
        "MAIL_ENABLED": False,
        "ADMIN_PASSWORD": "test-only-admin-password",
    })
    client = app.test_client()
    login = call(client, "post", "/auth/login", None, json={
        "account": "Admin",
        "password": "test-only-admin-password",
    })
    token = login[1]["token"]
    check("admin login", login[0] == 200)
    check("supplier created", call(client, "post", "/suppliers", token, json={"name": "Concurrent Supplier"})[0] == 201)

    item_payload = {
        "brand": "",
        "category": "Office Supplies",
        "supplier": "Concurrent Supplier",
        "uom": "pc",
        "stock": 1,
        "threshold": 1,
        "supplierPrice": 10,
        "retailMarkup": 10,
        "wholesaleMarkup": 5,
        "specialMarkup": 2,
    }

    barrier = threading.Barrier(11)
    results = []
    result_lock = threading.Lock()

    def create_item(index):
        thread_client = app.test_client()
        barrier.wait()
        status, data = call(
            thread_client,
            "post",
            "/inventory",
            token,
            json={**item_payload, "name": f"Concurrent item {index}"},
        )
        with result_lock:
            results.append((status, data))

    threads = [threading.Thread(target=create_item, args=(index,), daemon=True) for index in range(10)]
    for thread in threads:
        thread.start()
    barrier.wait()
    for thread in threads:
        thread.join(20)

    codes = [data["item"]["sku"] for status, data in results if status == 201]
    check("concurrent creation succeeds", len(results) == 10 and len(codes) == 10, results)
    check("concurrent codes are unique", len(codes) == len(set(codes)), codes)
    check("concurrent codes use the category sequence",
          set(codes) == {f"OS-{number:03d}" for number in range(1, 11)}, codes)

    category_status = call(client, "post", "/inventory/categories", token, json={"name": "Office Systems"})
    check("colliding category created", category_status[0] == 201)
    first_collision = call(client, "post", "/inventory", token, json={
        **item_payload,
        "name": "Collision item",
        "category": "Office Systems",
    })
    check("colliding prefix gets a deterministic suffix",
          first_collision[0] == 201 and first_collision[1]["item"]["sku"] == "OS2-001",
          first_collision)

    collision_id = first_collision[1]["item"]["id"]
    check("collision item archived", call(client, "delete", f"/inventory/{collision_id}", token)[0] == 200)
    second_collision = call(client, "post", "/inventory", token, json={
        **item_payload,
        "name": "Collision item two",
        "category": "Office Systems",
    })
    check("retired code is not reused",
          second_collision[0] == 201 and second_collision[1]["item"]["sku"] == "OS2-002",
          second_collision)

with tempfile.TemporaryDirectory() as folder:
    database_path = os.path.join(folder, "migration.sqlite")
    config = {
        "DB_ENGINE": "sqlite",
        "SQLITE_PATH": database_path,
        "SECRET_KEY": "item-code-migration-test",
        "MAIL_ENABLED": False,
        "ADMIN_PASSWORD": "test-only-admin-password",
    }
    create_app(config)
    raw = sqlite3.connect(database_path)
    raw.execute(
        "INSERT INTO inventory_items (name, sku, category, uom, created_at, updated_at) "
        "VALUES ('Legacy item', 'SP-001', 'Specialty Paper', 'pc', "
        "'2026-01-01 00:00:00', '2026-01-01 00:00:00')"
    )
    item_id = raw.execute("SELECT id FROM inventory_items WHERE sku = 'SP-001'").fetchone()[0]
    raw.execute(
        "INSERT INTO quotations (quotation_no, client, company, contact, payment, total, status, "
        "quote_date, valid_until, saved_at, updated_at) "
        "VALUES ('2394000999', 'Legacy client', 'Legacy company', '', 'COD', 10, 'Pending', "
        "'2026-01-01', '2026-02-01', '2026-01-01 00:00:00', '2026-01-01 00:00:00')"
    )
    quotation_id = raw.execute(
        "SELECT id FROM quotations WHERE quotation_no = '2394000999'"
    ).fetchone()[0]
    raw.execute("DROP TABLE item_code_registry")
    raw.execute("DROP TABLE item_code_sequences")
    raw.execute("ALTER TABLE quotation_items DROP COLUMN sku")
    raw.execute(
        "INSERT INTO quotation_items (quotation_id, line_no, item_id, name, qty, unit_price, amount) "
        "VALUES (?, 0, ?, 'Legacy item', 1, 10, 10)",
        (quotation_id, item_id),
    )
    raw.commit()
    raw.close()

    create_app(config)
    raw = sqlite3.connect(database_path)
    migrated_sku = raw.execute(
        "SELECT sku FROM quotation_items WHERE quotation_id = ?", (quotation_id,)
    ).fetchone()[0]
    registry_code = raw.execute(
        "SELECT code FROM item_code_registry WHERE code = 'SP-001'"
    ).fetchone()
    sequence_number = raw.execute(
        "SELECT next_number FROM item_code_sequences WHERE category_key = 'specialty paper'"
    ).fetchone()[0]
    raw.close()
    check("legacy quotation item receives its historical code", migrated_sku == "SP-001", migrated_sku)
    check("legacy code is added to the registry", registry_code is not None)
    check("legacy sequence resumes after the highest code", sequence_number == 1, sequence_number)

print(f"{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
