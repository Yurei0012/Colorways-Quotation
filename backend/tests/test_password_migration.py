"""Validate preservation of the legacy reversible password field on SQLite."""
import os
import sqlite3
import sys
import tempfile
from contextlib import closing

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app import create_app

fails = []


def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {extra}"))
    if not cond:
        fails.append(name)


with tempfile.TemporaryDirectory() as temp_dir:
    path = os.path.join(temp_dir, "password-migration.sqlite")
    cfg = {"DB_ENGINE": "sqlite", "SQLITE_PATH": path, "SECRET_KEY": "t", "MAIL_ENABLED": False,
           "ADMIN_PASSWORD": "test-only-admin-password"}
    create_app(cfg)

    with closing(sqlite3.connect(path)) as raw:
        raw.execute(
            "INSERT INTO users (role, account, name, email, password_hash, password_enc, must_change, "
            "access_quotation, access_inventory, access_saved, access_clients, access_settings, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, 1, 1, 0, 0, 0, 0, ?, ?)",
            ("employee", "employee@x.com", "Archived Employee", "employee@x.com",
             "scrypt:existing-employee-hash", "legacy-encrypted-secret",
             "2026-11-01 00:00:00", "2026-11-01 00:00:00"),
        )
        employee_id = raw.execute("SELECT id FROM users WHERE account = 'employee@x.com'").fetchone()[0]
        admin_hash = raw.execute("SELECT password_hash FROM users WHERE role = 'admin'").fetchone()[0]
        raw.execute(
            "INSERT INTO archive (entity_type, entity_id, title, subtitle, payload, deleted_by_id, "
            "deleted_by, deleted_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)",
            ("employee", employee_id, "Archived Employee", "employee@x.com",
             '{"id":"%d","email":"employee@x.com","password_enc":"legacy-archived-secret","name":"Archived Employee"}'
             % employee_id, "Admin", "2026-11-01 00:00:00"),
        )
        raw.commit()

    create_app(cfg)
    with closing(sqlite3.connect(path)) as raw:
        columns = {row[1] for row in raw.execute("PRAGMA table_info(users)").fetchall()}
        employee_hash = raw.execute(
            "SELECT password_hash FROM users WHERE account = 'employee@x.com'"
        ).fetchone()[0]
        employee_enc = raw.execute(
            "SELECT password_enc FROM users WHERE account = 'employee@x.com'"
        ).fetchone()[0]
        admin_hash_after = raw.execute("SELECT password_hash FROM users WHERE role = 'admin'").fetchone()[0]
        payload = raw.execute(
            "SELECT payload FROM archive WHERE entity_type = 'employee'"
        ).fetchone()[0]

    check("legacy password_enc column is retained", "password_enc" in columns)
    check("existing employee account and hash are preserved",
          employee_hash == "scrypt:existing-employee-hash")
    check("existing employee encrypted password is preserved",
          employee_enc == "legacy-encrypted-secret")
    check("existing admin account and hash are preserved", admin_hash_after == admin_hash)
    check("archived employee data remains", "Archived Employee" in payload)
    check("archived employee encrypted password is preserved",
          "legacy-archived-secret" in payload)

print(f"{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
