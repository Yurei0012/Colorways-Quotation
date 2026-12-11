"""Database access. MySQL in production (PyMySQL); SQLite only for the automated tests.

All SQL in the project is written once with %s placeholders and plain SQL that both engines accept,
so only the table definitions below differ per engine."""
import json
import re
import sqlite3
from datetime import datetime, timezone
from decimal import Decimal

from flask import g, current_app

try:
    import pymysql
    import pymysql.cursors
except ImportError:  # only needed when DB_ENGINE=mysql
    pymysql = None


class IntegrityError(Exception):
    """A UNIQUE / foreign-key rule was broken (same for both engines)."""


DEFAULT_INVENTORY_CATEGORIES = (
    "Paper Products", "Writing Supplies", "School Supplies", "Office Supplies",
    "Art & Craft Supplies", "Filing & Organization", "Electronics",
    "Cleaning & Maintenance", "Uncategorized",
)


def now_str():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def iso(value):
    """DB datetime (datetime or 'YYYY-MM-DD HH:MM:SS' UTC) -> ISO string with Z, or ''."""
    if value in (None, ""):
        return ""
    if isinstance(value, str):
        value = datetime.strptime(value[:19].replace("T", " "), "%Y-%m-%d %H:%M:%S")
    return value.strftime("%Y-%m-%dT%H:%M:%SZ")


def num(value):
    return float(value) if isinstance(value, (Decimal, int, float)) else (float(value) if value not in (None, "") else 0.0)


class Conn:
    def __init__(self, raw, engine):
        self.raw, self.engine = raw, engine

    def _prep(self, sql):
        return sql.replace("%s", "?") if self.engine == "sqlite" else sql

    def _cursor(self):
        if self.engine == "sqlite":
            return self.raw.cursor()
        return self.raw.cursor(pymysql.cursors.DictCursor)

    def _run(self, sql, params=()):
        cur = self._cursor()
        try:
            cur.execute(self._prep(sql), tuple(params))
        except sqlite3.IntegrityError as exc:
            raise IntegrityError(str(exc)) from exc
        except Exception as exc:
            if pymysql is not None and isinstance(exc, pymysql.err.IntegrityError):
                raise IntegrityError(str(exc)) from exc
            raise
        return cur

    def all(self, sql, params=()):
        cur = self._run(sql, params)
        rows = cur.fetchall()
        return [dict(r) for r in rows]

    def one(self, sql, params=()):
        cur = self._run(sql, params)
        row = cur.fetchone()
        return dict(row) if row else None

    def run(self, sql, params=()):
        """Runs INSERT / UPDATE / DELETE. Returns the new row id (inserts) or affected row count."""
        cur = self._run(sql, params)
        if sql.lstrip().upper().startswith("INSERT"):
            return cur.lastrowid
        return cur.rowcount

    def commit(self):
        self.raw.commit()

    def rollback(self):
        self.raw.rollback()

    def close(self):
        self.raw.close()


# ---------------------------------------------------------------- schema

def _ddl(engine):
    pk = "INTEGER PRIMARY KEY AUTOINCREMENT" if engine == "sqlite" else "INT AUTO_INCREMENT PRIMARY KEY"
    long_text = "TEXT" if engine == "sqlite" else "LONGTEXT"
    tail = "" if engine == "sqlite" else " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    tables = f"""
CREATE TABLE IF NOT EXISTS users (
  id {pk},
  role VARCHAR(20) NOT NULL,
  account VARCHAR(190) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL DEFAULT '',
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  password_enc TEXT NULL,
  must_change TINYINT NOT NULL DEFAULT 0,
  last_seen DATETIME NULL,
  session_version INT NOT NULL DEFAULT 0,
  access_quotation TINYINT NOT NULL DEFAULT 0,
  access_inventory TINYINT NOT NULL DEFAULT 0,
  access_saved TINYINT NOT NULL DEFAULT 0,
  access_clients TINYINT NOT NULL DEFAULT 0,
  access_settings TINYINT NOT NULL DEFAULT 0,
  access_database_backup TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
){tail};
CREATE TABLE IF NOT EXISTS suppliers (
  id {pk},
  name VARCHAR(120) NOT NULL UNIQUE,
  created_at DATETIME NOT NULL
){tail};
CREATE TABLE IF NOT EXISTS inventory_categories (
  id {pk},
  name VARCHAR(80) NOT NULL,
  name_key VARCHAR(160) NOT NULL UNIQUE,
  created_at DATETIME NOT NULL
){tail};
CREATE TABLE IF NOT EXISTS inventory_items (
  id {pk},
  name VARCHAR(160) NOT NULL,
  brand VARCHAR(120) NOT NULL DEFAULT '',
  sku VARCHAR(60) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'Uncategorized',
  supplier_id INT NULL,
  stock INT NOT NULL DEFAULT 0,
  uom VARCHAR(30) NOT NULL DEFAULT 'pc',
  supplier_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  retail_markup DECIMAL(8,2) NOT NULL DEFAULT 10,
  wholesale_markup DECIMAL(8,2) NOT NULL DEFAULT 5,
  special_markup DECIMAL(8,2) NOT NULL DEFAULT 2,
  retail_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  wholesale_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  special_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  supplier_link VARCHAR(500) NOT NULL DEFAULT '',
  threshold INT NOT NULL DEFAULT 8,
  stock_alert_state VARCHAR(8) NOT NULL DEFAULT 'normal',
  notes TEXT NULL,
  image {long_text} NULL,
  sort_order INT NOT NULL DEFAULT 0,
  version INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
){tail};
CREATE TABLE IF NOT EXISTS clients (
  id {pk},
  name VARCHAR(120) NOT NULL,
  company VARCHAR(160) NOT NULL,
  company_code VARCHAR(20) NOT NULL DEFAULT '',
  tin_number VARCHAR(40) NOT NULL DEFAULT '',
  address TEXT NOT NULL,
  mobile VARCHAR(40) NOT NULL DEFAULT '',
  landline VARCHAR(40) NOT NULL DEFAULT '',
  designation VARCHAR(100) NOT NULL DEFAULT '',
  industry VARCHAR(100) NOT NULL DEFAULT '',
  payment_terms VARCHAR(100) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
){tail};
CREATE TABLE IF NOT EXISTS quotations (
  id {pk},
  quotation_no VARCHAR(20) NOT NULL UNIQUE,
  client_id INT NULL,
  client VARCHAR(160) NOT NULL DEFAULT '',
  company VARCHAR(160) NOT NULL DEFAULT '',
  contact VARCHAR(255) NOT NULL DEFAULT '',
  address TEXT NULL,
  mobile VARCHAR(40) NOT NULL DEFAULT '',
  designation VARCHAR(100) NOT NULL DEFAULT '',
  payment VARCHAR(100) NOT NULL DEFAULT '',
  wholesale TINYINT NOT NULL DEFAULT 0,
  total DECIMAL(14,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending',
  quote_date DATE NOT NULL,
  valid_until DATE NOT NULL,
  saved_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  created_by VARCHAR(160) NOT NULL DEFAULT '',
  created_by_id INT NULL,
  revision_request TEXT NULL,
  approval_status VARCHAR(20) NOT NULL DEFAULT 'none',
  approval_by VARCHAR(160) NOT NULL DEFAULT '',
  approval_at DATETIME NULL,
  approval_requested_by_id INT NULL,
  sent_to VARCHAR(190) NOT NULL DEFAULT '',
  sent_at DATETIME NULL,
  version INT NOT NULL DEFAULT 0,
  subtotal DECIMAL(14,2) NOT NULL DEFAULT 0,
  discount_total DECIMAL(14,2) NOT NULL DEFAULT 0,
  promotion_snapshot {long_text} NULL
){tail};
CREATE TABLE IF NOT EXISTS quotation_items (
  id {pk},
  quotation_id INT NOT NULL,
  line_no INT NOT NULL DEFAULT 0,
  item_id INT NULL,
  name VARCHAR(200) NOT NULL,
  brand VARCHAR(120) NOT NULL DEFAULT '',
  uom VARCHAR(30) NOT NULL DEFAULT '',
  description VARCHAR(255) NOT NULL DEFAULT '',
  qty INT NOT NULL DEFAULT 1,
  unit_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  sku VARCHAR(60) NOT NULL DEFAULT '',
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
){tail};
CREATE TABLE IF NOT EXISTS promotions (
  id {pk},
  name VARCHAR(120) NOT NULL,
  kind VARCHAR(20) NOT NULL,
  discount_type VARCHAR(20) NOT NULL,
  discount_value DECIMAL(12,2) NOT NULL DEFAULT 0,
  trigger_type VARCHAR(20) NOT NULL DEFAULT 'manual',
  trigger_value {long_text} NULL,
  start_date DATE NULL,
  end_date DATE NULL,
  active TINYINT NOT NULL DEFAULT 1,
  stackable TINYINT NOT NULL DEFAULT 0,
  is_template TINYINT NOT NULL DEFAULT 0,
  created_by_id INT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
){tail};
CREATE TABLE IF NOT EXISTS promotion_items (
  id {pk},
  promotion_id INT NOT NULL,
  item_id INT NOT NULL,
  quantity INT NOT NULL DEFAULT 1,
  FOREIGN KEY (promotion_id) REFERENCES promotions(id) ON DELETE CASCADE
){tail};
CREATE TABLE IF NOT EXISTS item_code_sequences (
  category_key VARCHAR(160) NOT NULL PRIMARY KEY,
  code_prefix VARCHAR(20) NOT NULL,
  next_number INT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL
){tail};
CREATE TABLE IF NOT EXISTS item_code_registry (
  code VARCHAR(60) NOT NULL PRIMARY KEY,
  category_key VARCHAR(160) NOT NULL,
  assigned_at DATETIME NOT NULL
){tail};
CREATE TABLE IF NOT EXISTS presets (
  id {pk},
  name VARCHAR(80) NOT NULL,
  items {long_text} NOT NULL,
  created_by VARCHAR(160) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL
){tail};
CREATE TABLE IF NOT EXISTS activity_logs (
  id {pk},
  user_id INT NULL,
  employee VARCHAR(160) NOT NULL,
  logged_at DATETIME NOT NULL,
  activity VARCHAR(120) NOT NULL,
  module VARCHAR(60) NOT NULL,
  category VARCHAR(40) NOT NULL DEFAULT 'Other',
  detail TEXT NULL,
  affected_type VARCHAR(30) NOT NULL DEFAULT '',
  affected_id VARCHAR(64) NOT NULL DEFAULT '',
  previous_values {long_text} NULL,
  updated_values {long_text} NULL,
  outcome VARCHAR(20) NOT NULL DEFAULT 'success',
  request_id VARCHAR(64) NOT NULL DEFAULT ''
){tail};
CREATE TABLE IF NOT EXISTS idempotency_records (
  id {pk},
  user_id INT NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  method VARCHAR(10) NOT NULL,
  path VARCHAR(255) NOT NULL,
  request_hash VARCHAR(64) NOT NULL,
  response_status INT NOT NULL DEFAULT 0,
  response_body {long_text} NULL,
  created_at DATETIME NOT NULL,
  UNIQUE (user_id, idempotency_key)
){tail};
CREATE TABLE IF NOT EXISTS notifications (
  id {pk},
  user_id INT NULL,
  kind VARCHAR(40) NOT NULL,
  title VARCHAR(160) NOT NULL,
  message TEXT NULL,
  link VARCHAR(255) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  read_at DATETIME NULL
){tail};
CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(100) NOT NULL PRIMARY KEY,
  setting_value {long_text} NULL
){tail};
CREATE TABLE IF NOT EXISTS password_resets (
  id {pk},
  user_id INT NOT NULL,
  code_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  used TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL
){tail};
CREATE TABLE IF NOT EXISTS profile_codes (
  id {pk},
  user_id INT NOT NULL,
  purpose VARCHAR(32) NOT NULL DEFAULT 'profile',
  code_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  used TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL
){tail};
CREATE TABLE IF NOT EXISTS trusted_devices (
  id {pk},
  user_id INT NOT NULL,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL,
  last_used_at DATETIME NULL
){tail};
CREATE TABLE IF NOT EXISTS revoked_tokens (
  token_id VARCHAR(64) NOT NULL PRIMARY KEY,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NOT NULL
){tail};
CREATE TABLE IF NOT EXISTS archive (
  id {pk},
  entity_type VARCHAR(30) NOT NULL,
  entity_id INT NULL,
  title VARCHAR(255) NOT NULL DEFAULT '',
  subtitle VARCHAR(255) NOT NULL DEFAULT '',
  payload {long_text} NOT NULL,
  deleted_by_id INT NULL,
  deleted_by VARCHAR(160) NOT NULL DEFAULT '',
  deleted_at DATETIME NOT NULL
){tail};
"""
    indexes = [
        "CREATE INDEX idx_inventory_sku ON inventory_items (sku)",
        "CREATE UNIQUE INDEX idx_inventory_sku_unique ON inventory_items (sku)",
        "CREATE UNIQUE INDEX idx_item_code_prefix ON item_code_sequences (code_prefix)",
        "CREATE INDEX idx_quotations_client ON quotations (client_id)",
        "CREATE INDEX idx_qitems_quotation ON quotation_items (quotation_id)",
        "CREATE INDEX idx_logs_at ON activity_logs (logged_at)",
        "CREATE INDEX idx_archive_type ON archive (entity_type)",
        "CREATE INDEX idx_notifications_user ON notifications (user_id, read_at)",
        "CREATE INDEX idx_revoked_tokens_expiry ON revoked_tokens (expires_at)",
        "CREATE INDEX idx_trusted_devices_user ON trusted_devices (user_id, expires_at)",
    ]
    return [s.strip() for s in tables.split(";") if s.strip()], indexes


def schema_sql(engine="mysql"):
    tables, indexes = _ddl(engine)
    return ";\n\n".join(tables + indexes) + ";\n"


# Columns added after the first release. Existing databases get them with ALTER TABLE on start-up.
MIGRATIONS = [
    ("users", "must_change", "TINYINT NOT NULL DEFAULT 0"),
    ("users", "last_seen", "DATETIME NULL"),
    ("users", "session_version", "INT NOT NULL DEFAULT 0"),
    ("users", "access_database_backup", "TINYINT NOT NULL DEFAULT 0"),
    ("inventory_items", "stock_alert_state", "VARCHAR(8) NOT NULL DEFAULT 'normal'"),
    ("profile_codes", "purpose", "VARCHAR(32) NOT NULL DEFAULT 'profile'"),
    ("clients", "company_code", "VARCHAR(20) NOT NULL DEFAULT ''"),
    ("clients", "tin_number", "VARCHAR(40) NOT NULL DEFAULT ''"),
    ("clients", "landline", "VARCHAR(40) NOT NULL DEFAULT ''"),
    ("clients", "industry", "VARCHAR(100) NOT NULL DEFAULT ''"),
    ("quotations", "approval_status", "VARCHAR(20) NOT NULL DEFAULT 'none'"),
    ("quotations", "approval_by", "VARCHAR(160) NOT NULL DEFAULT ''"),
    ("quotations", "approval_at", "DATETIME NULL"),
    ("quotations", "approval_requested_by_id", "INT NULL"),
    ("quotations", "sent_to", "VARCHAR(190) NOT NULL DEFAULT ''"),
    ("quotations", "sent_at", "DATETIME NULL"),
    ("activity_logs", "category", "VARCHAR(40) NOT NULL DEFAULT 'Other'"),
    ("quotation_items", "sku", "VARCHAR(60) NOT NULL DEFAULT ''"),
    ("inventory_items", "version", "INT NOT NULL DEFAULT 0"),
    ("quotations", "version", "INT NOT NULL DEFAULT 0"),
    ("activity_logs", "affected_type", "VARCHAR(30) NOT NULL DEFAULT ''"),
    ("activity_logs", "affected_id", "VARCHAR(64) NOT NULL DEFAULT ''"),
    ("activity_logs", "previous_values", "TEXT NULL"),
    ("activity_logs", "updated_values", "TEXT NULL"),
    ("activity_logs", "outcome", "VARCHAR(20) NOT NULL DEFAULT 'success'"),
    ("activity_logs", "request_id", "VARCHAR(64) NOT NULL DEFAULT ''"),
    ("quotations", "subtotal", "DECIMAL(14,2) NOT NULL DEFAULT 0"),
    ("quotations", "discount_total", "DECIMAL(14,2) NOT NULL DEFAULT 0"),
    ("quotations", "promotion_snapshot", "TEXT NULL"),
]


def _has_column(conn, table, column):
    if conn.engine == "sqlite":
        return any(r["name"] == column for r in conn.all(f"PRAGMA table_info({table})"))
    return bool(conn.one("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() "
                         "AND TABLE_NAME = %s AND COLUMN_NAME = %s", (table, column))["n"])


def insert_row(conn, table, row, columns):
    """Re-inserts an archived record. Columns missing from an old archive entry are left to their defaults;
    the original id is kept unless something else has taken it."""
    cols = [c for c in columns if c in row]
    if "id" in cols and conn.one(f"SELECT id FROM {table} WHERE id = %s", (row["id"],)):
        cols.remove("id")
    return conn.run(f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))})", [row[c] for c in cols])


def item_code_prefix(category):
    """Derive a category prefix from the initials of its words."""
    words = re.findall(r"[A-Za-z0-9]+", str(category or ""))
    prefix = "".join(word[0] for word in words).upper()
    return prefix or "ITEM"


def _category_key(category):
    return str(category or "Uncategorized").strip().casefold() or "uncategorized"


def ensure_item_code_sequence(db, category):
    """Return a category sequence, resolving prefix collisions deterministically."""
    category_key = _category_key(category)
    row = db.one("SELECT code_prefix FROM item_code_sequences WHERE category_key = %s", (category_key,))
    if row:
        return row["code_prefix"]

    base = item_code_prefix(category)
    for attempt in range(100):
        prefix = base if attempt == 0 else f"{base}{attempt + 1}"
        if db.one("SELECT category_key FROM item_code_sequences WHERE code_prefix = %s", (prefix,)):
            continue
        try:
            db.run(
                "INSERT INTO item_code_sequences (category_key, code_prefix, next_number, updated_at) "
                "VALUES (%s, %s, 0, %s)",
                (category_key, prefix, now_str()),
            )
            return prefix
        except IntegrityError:
            row = db.one("SELECT code_prefix FROM item_code_sequences WHERE category_key = %s", (category_key,))
            if row:
                return row["code_prefix"]
    raise RuntimeError("Could not allocate a unique item-code prefix.")


def next_sku(db, category):
    """Preview the next available code without advancing the category sequence."""
    prefix = ensure_item_code_sequence(db, category)
    row = db.one("SELECT next_number FROM item_code_sequences WHERE category_key = %s", (_category_key(category),))
    number = int(row["next_number"]) + 1
    while db.one("SELECT code FROM item_code_registry WHERE code = %s", (f"{prefix}-{number:03d}",)):
        number += 1
    return f"{prefix}-{number:03d}"


def allocate_item_code(db, category):
    """Atomically allocate a category code. Allocated codes are retained forever."""
    prefix = ensure_item_code_sequence(db, category)
    category_key = _category_key(category)
    for _ in range(10000):
        db.run(
            "UPDATE item_code_sequences SET next_number = next_number + 1, updated_at = %s "
            "WHERE category_key = %s",
            (now_str(), category_key),
        )
        row = db.one("SELECT next_number FROM item_code_sequences WHERE category_key = %s", (category_key,))
        code = f"{prefix}-{int(row['next_number']):03d}"
        if db.one("SELECT code FROM item_code_registry WHERE code = %s", (code,)):
            continue
        try:
            db.run(
                "INSERT INTO item_code_registry (code, category_key, assigned_at) VALUES (%s, %s, %s)",
                (code, category_key, now_str()),
            )
            return code
        except IntegrityError:
            continue
    raise RuntimeError("Could not allocate a unique item code.")


def _backfill_item_code_integrity(conn):
    """Seed code history and category sequences for databases created before this feature."""
    registry = {}
    inventory = conn.all("SELECT id, sku, category FROM inventory_items")
    for row in inventory:
        code = str(row["sku"] or "").strip()
        if code:
            registry[code.casefold()] = (code, _category_key(row["category"]))

    archived = conn.all("SELECT subtitle, payload FROM archive WHERE entity_type = %s", ("inventory",))
    for row in archived:
        code = str(row["subtitle"] or "").strip()
        category = "Uncategorized"
        try:
            payload = json.loads(row["payload"])
            category = payload.get("category") or category
        except (TypeError, ValueError):
            pass
        if code:
            registry.setdefault(code.casefold(), (code, _category_key(category)))

    for code, category_key in registry.values():
        if not conn.one("SELECT code FROM item_code_registry WHERE code = %s", (code,)):
            conn.run(
                "INSERT INTO item_code_registry (code, category_key, assigned_at) VALUES (%s, %s, %s)",
                (code, category_key, now_str()),
            )

    categories = {row["category"] for row in inventory if row["category"]}
    categories.update(row["name"] for row in conn.all("SELECT name FROM inventory_categories"))
    for category in sorted(categories, key=str.casefold):
        prefix = ensure_item_code_sequence(conn, category)
        category_key = _category_key(category)
        maximum = 0
        for row in inventory:
            if _category_key(row["category"]) != category_key:
                continue
            match = re.fullmatch(re.escape(prefix) + r"-(\d+)", str(row["sku"] or ""), re.IGNORECASE)
            if match:
                maximum = max(maximum, int(match.group(1)))
        if maximum:
            conn.run(
                "UPDATE item_code_sequences SET next_number = %s, updated_at = %s "
                "WHERE category_key = %s AND next_number < %s",
                (maximum, now_str(), category_key, maximum),
            )

    for row in inventory:
        conn.run(
            "UPDATE quotation_items SET sku = %s WHERE item_id = %s AND (sku IS NULL OR sku = '')",
            (row["sku"], row["id"]),
        )
    for row in archived:
        try:
            payload = json.loads(row["payload"])
            item_id = payload.get("id")
            code = payload.get("sku")
            if item_id and code:
                conn.run(
                    "UPDATE quotation_items SET sku = %s WHERE item_id = %s AND (sku IS NULL OR sku = '')",
                    (code, item_id),
                )
        except (TypeError, ValueError):
            pass


# ---------------------------------------------------------------- connections

def _open(app, with_database=True):
    cfg = app.config
    if cfg["DB_ENGINE"] == "sqlite":
        raw = sqlite3.connect(cfg["SQLITE_PATH"], check_same_thread=False)
        raw.row_factory = sqlite3.Row
        raw.execute("PRAGMA foreign_keys = ON")
        return Conn(raw, "sqlite")
    if pymysql is None:
        raise RuntimeError("PyMySQL is not installed. Run: pip install -r requirements.txt")
    raw = pymysql.connect(
        host=cfg["MYSQL_HOST"], port=cfg["MYSQL_PORT"], user=cfg["MYSQL_USER"], password=cfg["MYSQL_PASSWORD"],
        database=cfg["MYSQL_DATABASE"] if with_database else None, charset="utf8mb4", autocommit=False,
    )
    return Conn(raw, "mysql")


def get_db():
    if "db" not in g:
        if current_app.config["DB_ENGINE"] == "sqlite" and current_app.config.get("_shared_conn"):
            g.db = current_app.config["_shared_conn"]   # :memory: databases live on one connection
            g.db_shared = True
        else:
            g.db = _open(current_app)
    return g.db


def close_db(exc=None):
    db = g.pop("db", None)
    if db is not None and not g.pop("db_shared", False):
        try:
            db.rollback()  # anything not committed by after_request is discarded
        finally:
            db.close()
    elif db is not None:
        db.rollback()


def init_db(app):
    """Creates the database + tables if missing and the single administrator account."""
    from security import hash_password  # local import: avoids a cycle at start-up
    from config import validate_initial_admin

    cfg = app.config
    if cfg["DB_ENGINE"] == "mysql":
        try:
            boot = _open(app, with_database=False)
            boot.raw.cursor().execute(
                f"CREATE DATABASE IF NOT EXISTS `{cfg['MYSQL_DATABASE']}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
            boot.commit()
            boot.close()
        except Exception as exc:
            raise RuntimeError(
                f"Could not reach MySQL at {cfg['MYSQL_HOST']}:{cfg['MYSQL_PORT']} as '{cfg['MYSQL_USER']}': {exc}\n"
                "Check that MySQL is running and that MYSQL_USER / MYSQL_PASSWORD in backend/.env are right.") from exc
    elif cfg["SQLITE_PATH"] == ":memory:":
        app.config["_shared_conn"] = _open(app)

    conn = app.config.get("_shared_conn") or _open(app)
    tables, indexes = _ddl(cfg["DB_ENGINE"])
    for stmt in tables:
        conn.run(stmt)
    for stmt in indexes:
        try:
            conn.run(stmt)
        except Exception as exc:           # index already exists
            if not re.search(r"exist|duplicate", str(exc), re.I):
                raise
            conn.rollback()
    conn.commit()
    for table, column, ddl in MIGRATIONS:
        if not _has_column(conn, table, column):
            conn.run(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}")
    _backfill_item_code_integrity(conn)
    conn.run("UPDATE quotations SET subtotal = total WHERE subtotal = 0 AND discount_total = 0")
    conn.run("UPDATE quotations SET promotion_snapshot = %s WHERE promotion_snapshot IS NULL", ("[]",))
    conn.run("UPDATE quotations SET status = %s WHERE status = %s", ("Pending", "Not Ordered"))
    conn.commit()

    if not conn.one("SELECT setting_key FROM app_settings WHERE setting_key = %s",
                    ("default_inventory_categories_seeded",)):
        for name in DEFAULT_INVENTORY_CATEGORIES:
            name_key = name.casefold()
            if not conn.one("SELECT id FROM inventory_categories WHERE name_key = %s", (name_key,)):
                conn.run(
                    "INSERT INTO inventory_categories (name, name_key, created_at) VALUES (%s, %s, %s)",
                    (name, name_key, now_str()),
                )
        conn.run(
            "INSERT INTO app_settings (setting_key, setting_value) VALUES (%s, %s)",
            ("default_inventory_categories_seeded", "1"),
        )
        conn.commit()

    if not conn.one("SELECT id FROM users WHERE role = %s", ("admin",)):
        validate_initial_admin(cfg)
        stamp = now_str()
        conn.run(
            "INSERT INTO users (role, account, name, email, password_hash, access_quotation, access_inventory, "
            "access_saved, access_clients, access_settings, created_at, updated_at) "
            "VALUES (%s, %s, %s, %s, %s, 1, 1, 1, 1, 1, %s, %s)",
            ("admin", cfg["ADMIN_ACCOUNT"], cfg["ADMIN_ACCOUNT"], cfg["ADMIN_EMAIL"],
             hash_password(cfg["ADMIN_PASSWORD"]), stamp, stamp))
        conn.commit()
    if not app.config.get("_shared_conn"):
        conn.close()
