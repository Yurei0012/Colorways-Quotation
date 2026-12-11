"""Security configuration and password-storage migrations. Run: python tests/test_security_migrations.py"""
import json
import os
import sqlite3
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))

from app import create_app
from auth_flow import call_with_login
from config import (
    DEVELOPMENT_MAIL_SECRET,
    DEVELOPMENT_SECRET_KEY,
    validate_initial_admin,
    validate_runtime_config,
)
from security import hash_password

fails = []


def check(name, condition, detail=""):
    print(("PASS " if condition else "FAIL ") + name + ("" if condition else f" -> {detail}"))
    if not condition:
        fails.append(name)


production_config = {
    "APP_ENV": "production",
    "SECRET_KEY": "s" * 40,
    "DB_ENGINE": "mysql",
    "MYSQL_HOST": "db.internal",
    "MYSQL_DATABASE": "colorways",
    "MYSQL_USER": "colorways_app",
    "MYSQL_PASSWORD": "d" * 24,
    "MAIL_SECRET": "m" * 40,
    "MAIL_ENABLED": True,
}
try:
    validate_runtime_config(production_config)
    check("secure production runtime configuration is accepted", True)
except RuntimeError as exc:
    check("secure production runtime configuration is accepted", False, str(exc))

for label, change in (
    ("known default secret is rejected", {"SECRET_KEY": DEVELOPMENT_SECRET_KEY}),
    ("root MySQL user is rejected", {"MYSQL_USER": "root"}),
    ("short MySQL password is rejected", {"MYSQL_PASSWORD": "short"}),
    ("known default mail secret is rejected", {"MAIL_SECRET": DEVELOPMENT_MAIL_SECRET}),
    ("production console mail is rejected", {"MAIL_ENABLED": False}),
):
    candidate = {**production_config, **change}
    try:
        validate_runtime_config(candidate)
        check(label, False, "no configuration error was raised")
    except RuntimeError:
        check(label, True)

for environment in ("development", "production"):
    for label, password in (("empty", ""), ("placeholder", "REPLACE_ME_with_a_password")):
        try:
            validate_initial_admin({
                "APP_ENV": environment,
                "ADMIN_CREDENTIALS_CONFIGURED": True,
                "ADMIN_PASSWORD": password,
            })
            check(f"{environment} {label} bootstrap password is rejected", False)
        except RuntimeError:
            check(f"{environment} {label} bootstrap password is rejected", True)

try:
    validate_initial_admin({
        "APP_ENV": "production",
        "ADMIN_CREDENTIALS_CONFIGURED": True,
        "ADMIN_PASSWORD": "a-unique-password-longer-than-twelve",
    })
    check("unique production bootstrap password is accepted", True)
except RuntimeError as exc:
    check("unique production bootstrap password is accepted", False, str(exc))

for label, credentials_configured, password in (
    ("missing production admin account/email configuration", False, "a-unique-password-longer-than-twelve"),
    ("short production bootstrap password", True, "too-short"),
):
    try:
        validate_initial_admin({
            "APP_ENV": "production",
            "ADMIN_CREDENTIALS_CONFIGURED": credentials_configured,
            "ADMIN_PASSWORD": password,
        })
        check(f"{label} is rejected", False)
    except RuntimeError:
        check(f"{label} is rejected", True)

try:
    create_app({
        "DB_ENGINE": "sqlite",
        "SQLITE_PATH": ":memory:",
        "SECRET_KEY": "development-test",
        "MAIL_ENABLED": False,
        "ADMIN_PASSWORD": "",
    })
    check("fresh development installation rejects missing admin password", False)
except RuntimeError:
    check("fresh development installation rejects missing admin password", True)

with tempfile.TemporaryDirectory() as folder:
    migration_path = os.path.join(folder, "migration.db")
    config = {"DB_ENGINE": "sqlite", "SQLITE_PATH": migration_path, "SECRET_KEY": "migration-test",
              "MAIL_ENABLED": False, "ADMIN_PASSWORD": "migration-test-admin-password"}
    create_app(config)
    saved_hash = hash_password("existing-employee-password")
    raw = sqlite3.connect(migration_path)
    raw.execute(
        "INSERT INTO users (role, account, name, email, password_hash, password_enc, must_change, "
        "access_quotation, access_inventory, access_saved, access_clients, access_settings, created_at, updated_at) "
        "VALUES ('employee', 'migrate@x.test', 'Migration User', 'migrate@x.test', ?, 'legacy-encrypted-copy', "
        "1, 1, 0, 0, 0, 0, '2026-01-01 00:00:00', '2026-01-01 00:00:00')",
        (saved_hash,),
    )
    archived = {
        "id": 2, "role": "employee", "account": "migrate@x.test", "name": "Migration User",
        "email": "migrate@x.test", "password_hash": saved_hash, "password_enc": "legacy-encrypted-copy",
        "must_change": 1,
    }
    raw.execute(
        "INSERT INTO archive (entity_type, entity_id, title, subtitle, payload, deleted_by, deleted_at) "
        "VALUES ('employee', 2, 'Migration User', 'migrate@x.test', ?, 'admin', '2026-01-01 00:00:00')",
        (json.dumps(archived),),
    )
    raw.commit()
    raw.close()

    create_app(config)
    raw = sqlite3.connect(migration_path)
    columns = {row[1] for row in raw.execute("PRAGMA table_info(users)")}
    migrated_hash = raw.execute("SELECT password_hash FROM users WHERE email = 'migrate@x.test'").fetchone()[0]
    migrated_enc = raw.execute("SELECT password_enc FROM users WHERE email = 'migrate@x.test'").fetchone()[0]
    archive_payload = json.loads(raw.execute("SELECT payload FROM archive WHERE entity_type = 'employee'").fetchone()[0])
    check("migration retains reversible password column", "password_enc" in columns)
    check("migration preserves existing employee password hash", migrated_hash == saved_hash)
    check("migration preserves existing employee encrypted password", migrated_enc == "legacy-encrypted-copy")
    check("migration preserves reversible archive copies",
          archive_payload["password_enc"] == "legacy-encrypted-copy")
    raw.close()

    session_migration_path = os.path.join(folder, "session-migration.db")
    raw = sqlite3.connect(session_migration_path)
    raw.execute(
        "CREATE TABLE users ("
        "id INTEGER PRIMARY KEY AUTOINCREMENT, role VARCHAR(20) NOT NULL, account VARCHAR(190) NOT NULL UNIQUE, "
        "name VARCHAR(120) NOT NULL DEFAULT '', email VARCHAR(190) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL, "
        "password_enc TEXT NULL, must_change TINYINT NOT NULL DEFAULT 0, last_seen DATETIME NULL, "
        "access_quotation TINYINT NOT NULL DEFAULT 0, access_inventory TINYINT NOT NULL DEFAULT 0, "
        "access_saved TINYINT NOT NULL DEFAULT 0, access_clients TINYINT NOT NULL DEFAULT 0, "
        "access_settings TINYINT NOT NULL DEFAULT 0, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL)"
    )
    raw.execute(
        "INSERT INTO users (role, account, name, email, password_hash, created_at, updated_at) "
        "VALUES ('admin', 'Legacy Admin', 'Legacy Admin', 'legacy-admin@x.test', 'preserved-hash', "
        "'2026-01-01 00:00:00', '2026-01-01 00:00:00')"
    )
    raw.commit()
    raw.close()
    session_migration_config = {
        "DB_ENGINE": "sqlite", "SQLITE_PATH": session_migration_path, "SECRET_KEY": "session-migration-test",
        "MAIL_ENABLED": False, "ADMIN_PASSWORD": "unused-bootstrap-password",
    }
    create_app(session_migration_config)
    raw = sqlite3.connect(session_migration_path)
    migrated_session_version = raw.execute(
        "SELECT session_version FROM users WHERE email = 'legacy-admin@x.test'"
    ).fetchone()[0]
    migrated_backup_access = raw.execute(
        "SELECT access_database_backup FROM users WHERE email = 'legacy-admin@x.test'"
    ).fetchone()[0]
    preserved_user_count = raw.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    check("existing users receive a default session version", migrated_session_version == 0)
    check("existing users receive database backup access disabled by default", migrated_backup_access == 0)
    check("session version migration preserves the existing account", preserved_user_count == 1)
    raw.close()

    restart_path = os.path.join(folder, "restart.db")
    first = {"DB_ENGINE": "sqlite", "SQLITE_PATH": restart_path, "SECRET_KEY": "restart-test",
             "ADMIN_PASSWORD": "initial-admin-password"}
    create_app(first)
    create_app({**first, "ADMIN_PASSWORD": ""})
    create_app({**first, "ADMIN_PASSWORD": "different-admin-password"})
    client = create_app({**first, "ADMIN_PASSWORD": ""}).test_client()
    old_login = call_with_login(client, "post", "/auth/login", json={"account": "Admin", "password": "initial-admin-password"})
    new_login = call_with_login(client, "post", "/auth/login", json={"account": "Admin", "password": "different-admin-password"})
    check("existing administrator works without bootstrap password and credentials are not overwritten",
          old_login[0] == 200 and new_login[0] == 401)

print(f"\n{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
