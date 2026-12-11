"""Phase 2 reliability checks: idempotency, optimistic concurrency and audit metadata."""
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


def call(client, method, path, token=None, key=None, **kwargs):
    headers = {}
    if key:
        headers["X-Idempotency-Key"] = key
    return call_with_login(client, method, path, token, headers=headers, **kwargs)


with tempfile.TemporaryDirectory() as folder:
    database_path = os.path.join(folder, "phase2.sqlite")
    app = create_app({
        "DB_ENGINE": "sqlite",
        "SQLITE_PATH": database_path,
        "SECRET_KEY": "phase2-test",
        "MAIL_ENABLED": False,
        "ADMIN_PASSWORD": "test-only-admin-password",
    })
    client = app.test_client()
    login_status, login = call(client, "post", "/auth/login", json={
        "account": "Admin",
        "password": "test-only-admin-password",
    })
    token = login["token"]
    check("admin login", login_status == 200)
    check("supplier created", call(client, "post", "/suppliers", token, json={"name": "Phase 2 Supplier"})[0] == 201)

    item = {
        "name": "Idempotent Item",
        "brand": "",
        "category": "Office Supplies",
        "supplier": "Phase 2 Supplier",
        "uom": "pc",
        "stock": 5,
        "threshold": 2,
        "supplierPrice": 10,
        "retailMarkup": 10,
        "wholesaleMarkup": 5,
        "specialMarkup": 2,
    }
    key = "phase2-create-item-001"
    first_status, first = call(client, "post", "/inventory", token, key=key, json=item)
    replay_status, replay = call(client, "post", "/inventory", token, key=key, json=item)
    mismatch_status, mismatch = call(client, "post", "/inventory", token, key=key, json={**item, "name": "Different"})

    check("idempotent create succeeds", first_status == 201)
    check("same-key replay returns the original response",
          replay_status == 201 and replay["item"]["id"] == first["item"]["id"], (replay_status, replay))
    check("same-key different payload is rejected", mismatch_status == 409, mismatch)
    with app.app_context():
        from db import get_db
        count = get_db().one("SELECT COUNT(*) AS n FROM inventory_items")["n"]
    check("idempotency prevents duplicate inventory records", count == 1, count)

    concurrent_key = "phase2-concurrent-create"
    concurrent_payload = {**item, "name": "Concurrent Idempotent Item"}
    concurrent_barrier = threading.Barrier(3)
    concurrent_results = []
    concurrent_lock = threading.Lock()

    def concurrent_create():
        thread_client = app.test_client()
        concurrent_barrier.wait()
        status, data = call(
            thread_client,
            "post",
            "/inventory",
            token,
            key=concurrent_key,
            json=concurrent_payload,
        )
        with concurrent_lock:
            concurrent_results.append((status, data))

    concurrent_threads = [threading.Thread(target=concurrent_create, daemon=True) for _ in range(2)]
    for thread in concurrent_threads:
        thread.start()
    concurrent_barrier.wait()
    for thread in concurrent_threads:
        thread.join(20)
    concurrent_statuses = [status for status, _ in concurrent_results]
    check("concurrent duplicate submission has one create outcome",
          concurrent_statuses.count(201) in (1, 2) and all(status in (201, 409) for status in concurrent_statuses),
          concurrent_results)
    with app.app_context():
        from db import get_db
        concurrent_count = get_db().one(
            "SELECT COUNT(*) AS n FROM inventory_items WHERE name = %s",
            ("Concurrent Idempotent Item",),
        )["n"]
    check("concurrent idempotency creates only one record", concurrent_count == 1, concurrent_count)

    item_id = first["item"]["id"]
    version = first["item"]["version"]
    barrier = threading.Barrier(3)
    update_results = []
    update_lock = threading.Lock()

    def update_item(name):
        thread_client = app.test_client()
        barrier.wait()
        status, data = call(
            thread_client,
            "put",
            f"/inventory/{item_id}",
            token,
            json={**item, "name": name, "version": version},
        )
        with update_lock:
            update_results.append((status, data))

    threads = [
        threading.Thread(target=update_item, args=("Concurrent Winner",), daemon=True),
        threading.Thread(target=update_item, args=("Concurrent Loser",), daemon=True),
    ]
    for thread in threads:
        thread.start()
    barrier.wait()
    for thread in threads:
        thread.join(20)

    statuses = [status for status, _ in update_results]
    check("concurrent update has one winner and one conflict",
          statuses.count(200) == 1 and statuses.count(409) == 1, update_results)

    logs_status, logs = call(client, "get", "/logs", token)
    audit = next(
        (entry for entry in logs["logs"] if entry["activity"] == "Edited Item Inventory"),
        None,
    )
    check("structured audit entry is returned", logs_status == 200 and audit is not None, audit)
    check("audit records actor and affected record",
          audit["employee"] == "Admin" and audit["affectedType"] == "inventory"
          and audit["affectedId"] == item_id, audit)
    check("audit records previous and updated values",
          audit["previousValues"]["name"] == "Idempotent Item"
          and audit["updatedValues"]["name"] in ("Concurrent Winner", "Concurrent Loser"), audit)
    check("audit records operation outcome", audit["outcome"] == "success", audit)

with tempfile.TemporaryDirectory() as folder:
    database_path = os.path.join(folder, "phase2-migration.sqlite")
    config = {
        "DB_ENGINE": "sqlite",
        "SQLITE_PATH": database_path,
        "SECRET_KEY": "phase2-migration-test",
        "MAIL_ENABLED": False,
        "ADMIN_PASSWORD": "test-only-admin-password",
    }
    create_app(config)
    raw = sqlite3.connect(database_path)
    raw.execute("ALTER TABLE inventory_items DROP COLUMN version")
    raw.execute("ALTER TABLE quotations DROP COLUMN version")
    raw.execute("ALTER TABLE activity_logs DROP COLUMN affected_type")
    raw.execute("ALTER TABLE activity_logs DROP COLUMN affected_id")
    raw.execute("ALTER TABLE activity_logs DROP COLUMN previous_values")
    raw.execute("ALTER TABLE activity_logs DROP COLUMN updated_values")
    raw.execute("ALTER TABLE activity_logs DROP COLUMN outcome")
    raw.execute("ALTER TABLE activity_logs DROP COLUMN request_id")
    raw.commit()
    raw.close()

    create_app(config)
    raw = sqlite3.connect(database_path)
    inventory_columns = {row[1] for row in raw.execute("PRAGMA table_info(inventory_items)")}
    quotation_columns = {row[1] for row in raw.execute("PRAGMA table_info(quotations)")}
    audit_columns = {row[1] for row in raw.execute("PRAGMA table_info(activity_logs)")}
    raw.close()
    check("inventory version migration is applied", "version" in inventory_columns)
    check("quotation version migration is applied", "version" in quotation_columns)
    check("structured audit columns are migrated",
          {"affected_type", "affected_id", "previous_values", "updated_values", "outcome", "request_id"} <= audit_columns)

print(f"{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
