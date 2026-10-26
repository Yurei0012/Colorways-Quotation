import json
import math
import os
import re
import secrets
import uuid
from pathlib import Path

import click
import pymysql
from dotenv import load_dotenv
from flask import Flask, Response, g, jsonify, redirect, request, send_from_directory, session
from pymysql.cursors import DictCursor
from pymysql.err import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from schema_defaults import DEFAULT_DATABASE_SCHEMA

BASE_DIR = Path(__file__).resolve().parent.parent
HTML_DIR = BASE_DIR / "html"
DATABASE_SCHEMA = BASE_DIR / "database" / "colorways-database.sql"
load_dotenv(Path(__file__).with_name(".env"))

DB_NAME = os.getenv("MYSQL_DATABASE", "colorways_quotation")
DB_HOST = os.getenv("MYSQL_HOST", "127.0.0.1")
DB_PORT = int(os.getenv("MYSQL_PORT", "3306"))
DB_USER = os.getenv("MYSQL_USER", "root")
DB_PASSWORD = os.getenv("MYSQL_PASSWORD", "")
ACCESS_KEYS = ("quotation", "inventory", "saved", "clients", "settings")
WORKSPACE_PAGES = {
    "quotation": "quotation.html",
    "inventory": "inventory.html",
    "clients": "clients.html",
    "saved": "savedquotations.html",
    "settings": "settings.html",
}
ADMIN_PAGES = {"employees.html", "register.html", "log.html", "archives.html"}
PUBLIC_PAGES = {"index.html", "forgot-password.html", "vibe.html"}

if not re.fullmatch(r"[A-Za-z0-9_]+", DB_NAME):
    raise RuntimeError("MYSQL_DATABASE must contain only letters, numbers, or underscores.")

app = Flask(__name__)
app.secret_key = os.getenv("FLASK_SECRET_KEY") or secrets.token_hex(32)
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.getenv("COOKIE_SECURE", "false").lower() == "true",
    PERMANENT_SESSION_LIFETIME=60 * 60 * 12,
)
app.config["DB_READY"] = False


def connect(database=True):
    options = {
        "host": DB_HOST,
        "port": DB_PORT,
        "user": DB_USER,
        "password": DB_PASSWORD,
        "charset": "utf8mb4",
        "cursorclass": DictCursor,
        "connect_timeout": 5,
        "autocommit": False,
    }
    if database:
        options["database"] = DB_NAME
    return pymysql.connect(**options)


def read_database_schema():
    try:
        return DATABASE_SCHEMA.read_text(encoding="utf-8")
    except FileNotFoundError:
        DATABASE_SCHEMA.parent.mkdir(parents=True, exist_ok=True)
        DATABASE_SCHEMA.write_text(DEFAULT_DATABASE_SCHEMA, encoding="utf-8")
        app.logger.warning("Database schema was missing and has been restored to %s", DATABASE_SCHEMA)
        return DEFAULT_DATABASE_SCHEMA


def _table_columns(cursor, table):
    cursor.execute(f"SHOW COLUMNS FROM `{table}`")
    return {row["Field"]: row for row in cursor.fetchall()}


def migrate_existing_database(connection):
    with connection.cursor() as cursor:
        user_columns = _table_columns(cursor, "users")
        if "access" not in user_columns:
            cursor.execute("ALTER TABLE users ADD COLUMN access JSON NULL")
        if "access" not in user_columns or user_columns["access"]["Null"] == "YES":
            legacy_access_columns = _table_columns(cursor, "users")
            access_columns = [f"can_{key}" for key in ACCESS_KEYS]
            if all(column in legacy_access_columns for column in access_columns):
                cursor.execute(
                    "SELECT id, access, " + ", ".join(access_columns) + " FROM users WHERE access IS NULL"
                )
                for row in cursor.fetchall():
                    access = {key: bool(row[f"can_{key}"]) for key in ACCESS_KEYS}
                    cursor.execute(
                        "UPDATE users SET access=%s WHERE id=%s",
                        (json.dumps(access), row["id"]),
                    )
            else:
                cursor.execute(
                    "UPDATE users SET access=%s WHERE access IS NULL",
                    (json.dumps({key: True for key in ACCESS_KEYS}),),
                )
            cursor.execute("ALTER TABLE users MODIFY COLUMN access JSON NOT NULL")

        quotation_columns = _table_columns(cursor, "quotations")
        if "data" not in quotation_columns:
            cursor.execute("ALTER TABLE quotations ADD COLUMN data JSON NULL")
        if "data" not in quotation_columns or quotation_columns["data"]["Null"] == "YES":
            cursor.execute("SHOW TABLES LIKE 'quotation_items'")
            has_quotation_items = cursor.fetchone() is not None
            cursor.execute("SELECT * FROM quotations WHERE data IS NULL")
            quotations = cursor.fetchall()
            for row in quotations:
                items = []
                if has_quotation_items:
                    cursor.execute(
                        "SELECT item_id, name, brand, uom, description, quantity, unit_price, amount "
                        "FROM quotation_items WHERE quotation_id=%s ORDER BY sort_order, id",
                        (row["id"],),
                    )
                    items = [
                        {
                            "itemId": item["item_id"],
                            "name": item["name"],
                            "brand": item["brand"],
                            "uom": item["uom"],
                            "description": item["description"],
                            "qty": float(item["quantity"]),
                            "unitPrice": float(item["unit_price"]),
                            "amount": float(item["amount"]),
                        }
                        for item in cursor.fetchall()
                    ]
                quotation = {
                    "id": row["id"],
                    "quotationNo": row["quotation_no"],
                    "company": row["company"],
                    "clientId": row.get("client_id", ""),
                    "client": row.get("client_name", ""),
                    "contact": row.get("contact", ""),
                    "address": row.get("address", ""),
                    "mobile": row.get("mobile", ""),
                    "designation": row.get("designation", ""),
                    "payment": row.get("payment_terms", ""),
                    "date": row.get("quotation_date", ""),
                    "validUntil": row.get("valid_until", ""),
                    "savedDate": row.get("saved_date", ""),
                    "createdBy": row.get("created_by", ""),
                    "wholesale": bool(row.get("wholesale", False)),
                    "revisionRequest": row.get("revision_request", ""),
                    "status": row["status"],
                    "total": float(row["total"]),
                    "items": items,
                }
                cursor.execute(
                    "UPDATE quotations SET data=%s WHERE id=%s",
                    (json.dumps(quotation, ensure_ascii=False), row["id"]),
                )
            cursor.execute("ALTER TABLE quotations MODIFY COLUMN data JSON NOT NULL")

        inventory_columns = _table_columns(cursor, "inventory_items")
        if "data" not in inventory_columns:
            cursor.execute("ALTER TABLE inventory_items ADD COLUMN data JSON NULL")
        if "data" not in inventory_columns or inventory_columns["data"]["Null"] == "YES":
            cursor.execute("SELECT * FROM inventory_items WHERE data IS NULL")
            for row in cursor.fetchall():
                item = {
                    "id": row["id"],
                    "sku": row["sku"],
                    "name": row["name"],
                    "brand": row["brand"],
                    "category": row["category"],
                    "supplier": row["supplier"],
                    "stock": row["stock"],
                    "uom": row["uom"],
                    "supplierPrice": float(row["supplier_price"]),
                    "retailPrice": float(row["retail_price"]),
                    "wholesalePrice": float(row["wholesale_price"]),
                    "specialPrice": float(row["special_price"]),
                    "retailMarkup": float(row["retail_markup"]),
                    "wholesaleMarkup": float(row["wholesale_markup"]),
                    "specialMarkup": float(row["special_markup"]),
                    "supplierLink": row["supplier_link"],
                    "threshold": row["threshold"],
                    "notes": row["notes"] or "",
                    "image": row["image"] or "",
                }
                cursor.execute(
                    "UPDATE inventory_items SET data=%s WHERE id=%s",
                    (json.dumps(item, ensure_ascii=False), row["id"]),
                )
            cursor.execute("ALTER TABLE inventory_items MODIFY COLUMN data JSON NOT NULL")
            cursor.execute("ALTER TABLE inventory_items MODIFY COLUMN name VARCHAR(200) NOT NULL DEFAULT ''")
            cursor.execute("ALTER TABLE inventory_items MODIFY COLUMN notes TEXT NULL")
            cursor.execute("ALTER TABLE inventory_items MODIFY COLUMN image LONGTEXT NULL")

        cursor.execute(
            "INSERT IGNORE INTO schema_migrations (version) "
            "VALUES ('client_quotation_count_includes_saved_quotes_v1')"
        )
        if cursor.rowcount == 1:
            cursor.execute(
                "UPDATE clients c JOIN ("
                "SELECT JSON_UNQUOTE(JSON_EXTRACT(data, '$.clientId')) AS client_id, "
                "COUNT(*) AS quote_count FROM quotations "
                "WHERE JSON_EXTRACT(data, '$.clientId') IS NOT NULL "
                "GROUP BY JSON_UNQUOTE(JSON_EXTRACT(data, '$.clientId'))"
                ") q ON q.client_id = c.id "
                "SET c.quotation_count = c.quotation_count + q.quote_count"
            )


def adjust_client_quotation_count(cursor, client_id, change):
    if client_id is not None and str(client_id).strip():
        cursor.execute(
            "UPDATE clients SET quotation_count = GREATEST(quotation_count + %s, 0) WHERE id = %s",
            (change, client_id),
        )


def init_database():
    server = connect(database=False)
    try:
        with server.cursor() as cursor:
            cursor.execute(
                f"CREATE DATABASE IF NOT EXISTS `{DB_NAME}` "
                "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
            )
        server.commit()
    finally:
        server.close()

    database = connect()
    try:
        with database.cursor() as cursor:
            schema = read_database_schema()
            for statement in schema.split(";"):
                if statement.strip():
                    cursor.execute(statement.strip())
        migrate_existing_database(database)
        database.commit()
    finally:
        database.close()
    app.config["DB_READY"] = True


def normalized_access(raw):
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except (TypeError, json.JSONDecodeError):
            raw = {}
    raw = raw if isinstance(raw, dict) else {}
    return {key: raw.get(key) is True for key in ACCESS_KEYS}


def public_user(row):
    access = normalized_access(row.get("access"))
    if row["role"] == "admin":
        access = {key: True for key in ACCESS_KEYS}
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "role": row["role"],
        "access": access,
    }


def find_user_by_id(user_id):
    if not user_id:
        return None
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT * FROM users WHERE id = %s", (user_id,))
            return cursor.fetchone()
    finally:
        connection.close()


def current_user():
    if "current_user" not in g:
        g.current_user = find_user_by_id(session.get("user_id"))
    return g.current_user


def error(message, status):
    return jsonify({"error": message}), status


def quotation_user(require_quotation_access=False):
    user = current_user()
    if not user:
        return None, error("Sign in to access quotations.", 401)
    access = normalized_access(user.get("access"))
    if user["role"] != "admin":
        allowed = access.get("quotation")
        if not require_quotation_access:
            allowed = allowed or access.get("saved")
        if not allowed:
            return None, error("Quotation access required.", 403)
    return user, None


def validate_quotation(data):
    if not isinstance(data, dict):
        return None
    quotation = dict(data)
    quotation_id = quotation.get("id")
    quotation_no = quotation.get("quotationNo")
    items = quotation.get("items")
    status = quotation.get("status", "Not Ordered")
    try:
        total = float(quotation.get("total", 0))
    except (TypeError, ValueError, OverflowError):
        return None
    if (
        not isinstance(quotation_id, str)
        or not quotation_id.strip()
        or len(quotation_id) > 64
        or not isinstance(quotation_no, (str, int))
        or not str(quotation_no).strip()
        or len(str(quotation_no)) > 32
        or not isinstance(items, list)
        or not items
        or len(items) > 1000
        or any(not isinstance(item, dict) for item in items)
        or not isinstance(status, str)
        or status not in {"Not Ordered", "Ordered", "Sent", "Pending"}
        or not math.isfinite(total)
        or total < 0
    ):
        return None
    quotation["id"] = quotation_id.strip()
    quotation["quotationNo"] = str(quotation_no).strip()
    quotation["status"] = status
    quotation["total"] = round(total, 2)
    return quotation


def validate_inventory(data):
    if not isinstance(data, dict):
        return None
    items = data.get("items")
    suppliers = data.get("suppliers")
    if not isinstance(items, list) or len(items) > 10000 or not isinstance(suppliers, list) or len(suppliers) > 2000:
        return None

    normalized_items = []
    ids = set()
    skus = set()
    for item in items:
        if not isinstance(item, dict):
            return None
        item_id = item.get("id")
        sku = item.get("sku")
        name = item.get("name")
        stock = item.get("stock")
        if (
            not isinstance(item_id, str) or not item_id.strip() or len(item_id) > 64
            or not isinstance(sku, str) or not sku.strip() or len(sku) > 120
            or not isinstance(name, str) or not name.strip() or len(name) > 200
            or not isinstance(stock, int) or isinstance(stock, bool) or stock < 0
            or item_id in ids or sku.casefold() in skus
        ):
            return None
        if any(
            not isinstance(item.get(key, ""), str) or len(item.get(key, "")) > maximum
            for key, maximum in (("brand", 200), ("category", 200), ("supplier", 200), ("uom", 40))
        ):
            return None
        for key in ("supplierPrice", "retailPrice", "wholesalePrice", "specialPrice"):
            try:
                price = float(item.get(key, 0))
            except (TypeError, ValueError, OverflowError):
                return None
            if not math.isfinite(price) or price < 0:
                return None
        ids.add(item_id)
        skus.add(sku.casefold())
        normalized_items.append(dict(item))

    normalized_suppliers = []
    supplier_ids = set()
    supplier_names = set()
    for supplier in suppliers:
        if not isinstance(supplier, dict):
            return None
        supplier_id = supplier.get("id")
        name = supplier.get("name")
        if (
            not isinstance(supplier_id, str) or not supplier_id.strip() or len(supplier_id) > 64
            or not isinstance(name, str) or not name.strip() or len(name) > 120
            or supplier_id in supplier_ids or name.strip().casefold() in supplier_names
        ):
            return None
        supplier_ids.add(supplier_id)
        supplier_names.add(name.strip().casefold())
        normalized_suppliers.append({"id": supplier_id, "name": name.strip()})
    return {"items": normalized_items, "suppliers": normalized_suppliers}


def quotation_from_row(row):
    data = row["data"]
    if isinstance(data, str):
        data = json.loads(data)
    if not isinstance(data, dict):
        raise ValueError("Stored quotation data must be a JSON object.")
    return data


def landing_page(user):
    if user["role"] == "admin":
        return "employees.html"
    access = normalized_access(user.get("access"))
    for key in ACCESS_KEYS:
        if access.get(key):
            return WORKSPACE_PAGES[key]
    return "index.html"


@app.before_request
def prepare_database():
    if not app.config["DB_READY"]:
        try:
            init_database()
        except Exception:
            app.logger.exception("Database initialization failed")
            return error("Database is unavailable. Check the backend .env settings.", 503)


@app.get("/")
def root():
    return redirect("/index.html")


@app.post("/api/auth/login")
def login():
    data = request.get_json(silent=True) or {}
    email = str(data.get("account", "")).strip().lower()
    password = data.get("password", "")
    if not email or not isinstance(password, str) or not password:
        return error("Enter your email and password.", 400)

    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT * FROM users WHERE email = %s", (email,))
            row = cursor.fetchone()
    finally:
        connection.close()

    if not row or not check_password_hash(row["password_hash"], password):
        return error("Incorrect account or password.", 401)
    user = public_user(row)
    if user["role"] == "employee" and not any(user["access"].values()):
        return error("Your account is restricted to all access. Please contact an administrator.", 403)
    session.clear()
    session["user_id"] = row["id"]
    session.permanent = data.get("rememberMe") is True
    return jsonify({"user": user, "home": landing_page(user)})


@app.get("/api/auth/session")
def auth_session():
    user = current_user()
    if not user:
        return error("Not signed in.", 401)
    return jsonify({"user": public_user(user), "home": landing_page(user)})


@app.post("/api/auth/logout")
def logout():
    session.clear()
    return jsonify({"ok": True})


def sql_literal(value):
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "1" if value else "0"
    if isinstance(value, (int, float)):
        return str(value)
    if isinstance(value, (dict, list)):
        value = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, bytes):
        return "X'" + value.hex() + "'"
    if hasattr(value, "isoformat"):
        value = value.isoformat(sep=" ") if hasattr(value, "hour") else value.isoformat()
    escaped = str(value).replace("\\", "\\\\").replace("'", "\\'")
    escaped = escaped.replace("\0", "\\0").replace("\n", "\\n").replace("\r", "\\r").replace("\x1a", "\\Z")
    return "'" + escaped + "'"


@app.get("/api/admin/database/export")
def export_database_sql():
    admin = current_user()
    if not admin or admin["role"] != "admin":
        return error("Administrator access required.", 403)

    connection = connect()
    try:
        statements = [
            "-- Colorways database backup. Import with: mysql -u USER -p < this-file",
            "SET NAMES utf8mb4;",
            f"CREATE DATABASE IF NOT EXISTS `{DB_NAME}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;",
            f"USE `{DB_NAME}`;",
            read_database_schema(),
        ]
        with connection.cursor() as cursor:
            for table in (
                "users",
                "quotations",
                "inventory_items",
                "inventory_suppliers",
                "clients",
                "client_purchased_items",
            ):
                cursor.execute(f"SELECT * FROM `{table}`")
                columns = [item[0] for item in cursor.description]
                names = ", ".join(f"`{name}`" for name in columns)
                for row in cursor.fetchall():
                    values = ", ".join(sql_literal(row[name]) for name in columns)
                    statements.append(f"INSERT INTO `{table}` ({names}) VALUES ({values});")
    finally:
        connection.close()

    content = "\n\n".join(statements) + "\n"
    return Response(
        content,
        mimetype="application/sql",
        headers={"Content-Disposition": "attachment; filename=colorways-database.sql"},
    )


@app.patch("/api/auth/profile")
def update_profile():
    user = current_user()
    if not user:
        return error("Sign in again to update your profile.", 401)
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    if not name:
        return error("Enter your name.", 400)
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        return error("Enter a valid email address.", 400)
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute("UPDATE users SET name=%s, email=%s WHERE id=%s", (name, email, user["id"]))
        connection.commit()
    except IntegrityError:
        connection.rollback()
        return error("That email already has an account.", 409)
    finally:
        connection.close()
    updated = find_user_by_id(user["id"])
    return jsonify({"user": public_user(updated)})


@app.post("/api/auth/password")
def update_password():
    user = current_user()
    if not user:
        return error("Sign in again to change your password.", 401)
    data = request.get_json(silent=True) or {}
    old_password = data.get("currentPassword", "")
    new_password = data.get("newPassword", "")
    if not isinstance(old_password, str) or not check_password_hash(user["password_hash"], old_password):
        return error("That isn't your current password.", 400)
    if not isinstance(new_password, str) or len(new_password) < 8:
        return error("Use a password of at least 8 characters.", 400)
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                "UPDATE users SET password_hash=%s WHERE id=%s",
                (generate_password_hash(new_password), user["id"]),
            )
        connection.commit()
    finally:
        connection.close()
    return jsonify({"ok": True})


@app.route("/api/employees", methods=["GET", "POST"])
def employees():
    admin = current_user()
    if not admin or admin["role"] != "admin":
        return error("Administrator access required.", 403)

    if request.method == "GET":
        connection = connect()
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT id, name, email, role, access FROM users WHERE role='employee' ORDER BY name")
                rows = cursor.fetchall()
        finally:
            connection.close()
        return jsonify({"employees": [public_user(row) | {"passwordSet": True} for row in rows]})

    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    password = data.get("password", "")
    access = normalized_access(data.get("access"))
    if not name:
        return error("Enter the employee's name.", 400)
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        return error("Enter a valid email address.", 400)
    if not isinstance(password, str) or len(password) < 8:
        return error("Use a password of at least 8 characters.", 400)

    user_id = str(uuid.uuid4())
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                "INSERT INTO users (id, name, email, password_hash, role, access) VALUES (%s,%s,%s,%s,'employee',%s)",
                (user_id, name, email, generate_password_hash(password), json.dumps(access)),
            )
        connection.commit()
    except IntegrityError:
        connection.rollback()
        return error("That email already has an account.", 409)
    finally:
        connection.close()
    return jsonify({"employee": {"id": user_id, "name": name, "email": email, "role": "employee", "access": access, "passwordSet": True}}), 201


@app.patch("/api/employees/<user_id>/access")
def update_employee_access(user_id):
    admin = current_user()
    if not admin or admin["role"] != "admin":
        return error("Administrator access required.", 403)
    access = normalized_access((request.get_json(silent=True) or {}).get("access"))
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute("UPDATE users SET access=%s WHERE id=%s AND role='employee'", (json.dumps(access), user_id))
            if cursor.rowcount != 1:
                connection.rollback()
                return error("Employee not found.", 404)
        connection.commit()
    finally:
        connection.close()
    return jsonify({"access": access})


@app.delete("/api/employees/<user_id>")
def delete_employee(user_id):
    admin = current_user()
    if not admin or admin["role"] != "admin":
        return error("Administrator access required.", 403)
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute("DELETE FROM users WHERE id=%s AND role='employee'", (user_id,))
            deleted = cursor.rowcount
        connection.commit()
    finally:
        connection.close()
    if not deleted:
        return error("Employee not found.", 404)
    return jsonify({"ok": True})


@app.get("/api/quotations")
def list_quotations():
    _, denied = quotation_user()
    if denied:
        return denied
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT data FROM quotations ORDER BY saved_at DESC, created_at DESC")
            rows = cursor.fetchall()
    finally:
        connection.close()
    return jsonify({"quotations": [quotation_from_row(row) for row in rows]})


@app.post("/api/quotations")
def create_quotation():
    user, denied = quotation_user(require_quotation_access=True)
    if denied:
        return denied
    quotation = validate_quotation(request.get_json(silent=True))
    if not quotation:
        return error("Provide a valid quotation with at least one item.", 400)
    quotation["createdBy"] = user["name"]
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                "INSERT INTO quotations "
                "(id, quotation_no, created_by_user_id, company, status, total, data) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s)",
                (
                    quotation["id"],
                    quotation["quotationNo"],
                    user["id"],
                    str(quotation.get("company") or quotation.get("client") or "Client")[:120],
                    quotation["status"],
                    quotation["total"],
                    json.dumps(quotation, ensure_ascii=False),
                ),
            )
            adjust_client_quotation_count(cursor, quotation.get("clientId"), 1)
        connection.commit()
    except IntegrityError:
        connection.rollback()
        return error("That quotation ID or number already exists.", 409)
    finally:
        connection.close()
    return jsonify({"quotation": quotation}), 201


@app.put("/api/quotations/<quotation_id>")
def update_quotation(quotation_id):
    _, denied = quotation_user(require_quotation_access=True)
    if denied:
        return denied
    quotation = validate_quotation(request.get_json(silent=True))
    if not quotation or quotation["id"] != quotation_id:
        return error("Provide a valid quotation.", 400)
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT data FROM quotations WHERE id = %s", (quotation_id,))
            row = cursor.fetchone()
            if not row:
                return error("Quotation not found.", 404)
            original = quotation_from_row(row)
            quotation["createdBy"] = original.get("createdBy", "Workspace user")
            old_client_id = original.get("clientId")
            new_client_id = quotation.get("clientId")
            cursor.execute(
                "UPDATE quotations SET quotation_no=%s, company=%s, status=%s, total=%s, "
                "saved_at=CURRENT_TIMESTAMP, data=%s WHERE id=%s",
                (
                    quotation["quotationNo"],
                    str(quotation.get("company") or quotation.get("client") or "Client")[:120],
                    quotation["status"],
                    quotation["total"],
                    json.dumps(quotation, ensure_ascii=False),
                    quotation_id,
                ),
            )
            if str(old_client_id or "") != str(new_client_id or ""):
                adjust_client_quotation_count(cursor, old_client_id, -1)
                adjust_client_quotation_count(cursor, new_client_id, 1)
        connection.commit()
    except IntegrityError:
        connection.rollback()
        return error("That quotation ID or number already exists.", 409)
    finally:
        connection.close()
    return jsonify({"quotation": quotation})


@app.patch("/api/quotations/<quotation_id>")
def update_quotation_details(quotation_id):
    _, denied = quotation_user()
    if denied:
        return denied
    updates = request.get_json(silent=True)
    if not isinstance(updates, dict) or not updates or not set(updates).issubset({"status", "revisionRequest"}):
        return error("Only quotation status and revision requests can be changed here.", 400)
    status = updates.get("status")
    revision_request = updates.get("revisionRequest")
    if status is not None and (
        not isinstance(status, str) or status not in {"Not Ordered", "Ordered", "Sent", "Pending"}
    ):
        return error("Choose a valid quotation status.", 400)
    if revision_request is not None and (
        not isinstance(revision_request, str) or len(revision_request) > 500
    ):
        return error("Revision requests must be 500 characters or fewer.", 400)

    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT data FROM quotations WHERE id = %s", (quotation_id,))
            row = cursor.fetchone()
            if not row:
                return error("Quotation not found.", 404)
            quotation = quotation_from_row(row)
            if status is not None:
                quotation["status"] = status
            if revision_request is not None:
                quotation["revisionRequest"] = revision_request
            cursor.execute(
                "UPDATE quotations SET status=%s, data=%s WHERE id=%s",
                (quotation.get("status", "Not Ordered"), json.dumps(quotation, ensure_ascii=False), quotation_id),
            )
        connection.commit()
    finally:
        connection.close()
    return jsonify({"quotation": quotation})


@app.delete("/api/quotations/<quotation_id>")
def delete_quotation(quotation_id):
    _, denied = quotation_user()
    if denied:
        return denied
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT data FROM quotations WHERE id = %s", (quotation_id,))
            row = cursor.fetchone()
            if not row:
                return error("Quotation not found.", 404)
            quotation = quotation_from_row(row)
            cursor.execute("DELETE FROM quotations WHERE id = %s", (quotation_id,))
            deleted = cursor.rowcount
            if deleted:
                adjust_client_quotation_count(cursor, quotation.get("clientId"), -1)
        connection.commit()
    finally:
        connection.close()
    if not deleted:
        return error("Quotation not found.", 404)
    return jsonify({"ok": True})


def clients_user():
    user = current_user()
    if not user:
        return None, error("Sign in to access clients.", 401)
    access = normalized_access(user.get("access"))
    if user["role"] != "admin" and not (access.get("clients") or access.get("quotation")):
        return None, error("Client or quotation access required.", 403)
    return user, None


def validate_client(data):
    if not isinstance(data, dict):
        return None
    client = dict(data)
    client_id = client.get("id")
    public_id = client.get("clientId")
    if not isinstance(client_id, (str, int)) or not str(client_id).strip() or len(str(client_id)) > 64:
        return None
    if public_id is not None and (not isinstance(public_id, (str, int)) or len(str(public_id)) > 32):
        return None
    for key, maximum in {
        "name": 120,
        "company": 120,
        "address": 255,
        "mobile": 40,
        "designation": 100,
        "paymentTerms": 100,
    }.items():
        value = client.get(key, "")
        if not isinstance(value, str) or len(value.strip()) > maximum:
            return None
        client[key] = value.strip()
    if not client["name"] or not client["company"] or not client["address"]:
        return None
    purchased = client.get("purchased", [])
    if not isinstance(purchased, list) or len(purchased) > 1000:
        return None
    if any(
        not isinstance(item, dict)
        or not isinstance(item.get("item", ""), str)
        or len(item.get("item", "")) > 255
        or not isinstance(item.get("qty", ""), (str, int, float))
        or len(str(item.get("qty", ""))) > 120
        for item in purchased
    ):
        return None
    try:
        quotation_count = int(client.get("quotations", 0))
    except (TypeError, ValueError, OverflowError):
        return None
    if quotation_count < 0 or quotation_count > 2147483647:
        return None
    client["id"] = str(client_id).strip()
    client["clientId"] = str(client.get("clientId", "")).strip()
    client["purchased"] = purchased
    client["quotations"] = quotation_count
    return client


def client_from_row(row, purchased):
    return {
        "id": row["id"],
        "clientId": row["client_id"],
        "name": row["name"],
        "company": row["company"],
        "address": row["address"],
        "mobile": row["mobile"],
        "designation": row["designation"],
        "paymentTerms": row["payment_terms"],
        "quotations": row["quotation_count"],
        "purchased": purchased,
    }


def next_client_id(connection):
    with connection.cursor() as cursor:
        cursor.execute("SELECT COALESCE(MAX(CAST(client_id AS UNSIGNED)), 0) AS max_client_id FROM clients")
        row = cursor.fetchone()
    return str(int(row["max_client_id"] or 0) + 1)


def save_client_purchased_items(cursor, client_id, purchased):
    cursor.execute("DELETE FROM client_purchased_items WHERE client_id=%s", (client_id,))
    for index, item in enumerate(purchased):
        cursor.execute(
            "INSERT INTO client_purchased_items (client_id, sort_order, item, quantity) VALUES (%s,%s,%s,%s)",
            (client_id, index, str(item.get("item", "")), str(item.get("qty", ""))),
        )


def insert_client(connection, client):
    with connection.cursor() as cursor:
        cursor.execute(
            "INSERT INTO clients "
            "(id, client_id, name, company, address, mobile, designation, payment_terms, quotation_count) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (
                client["id"], client["clientId"], client["name"], client["company"],
                client["address"], client["mobile"], client["designation"],
                client["paymentTerms"], client["quotations"],
            ),
        )
        save_client_purchased_items(cursor, client["id"], client["purchased"])


@app.route("/api/clients", methods=["GET", "POST"])
def clients():
    _, denied = clients_user()
    if denied:
        return denied
    if request.method == "GET":
        connection = connect()
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT * FROM clients WHERE archived_at IS NULL ORDER BY name, id")
                rows = cursor.fetchall()
                records = []
                for row in rows:
                    cursor.execute(
                        "SELECT item, quantity FROM client_purchased_items "
                        "WHERE client_id=%s ORDER BY sort_order, id",
                        (row["id"],),
                    )
                    purchased = [
                        {"item": item["item"], "qty": item["quantity"]}
                        for item in cursor.fetchall()
                    ]
                    records.append(client_from_row(row, purchased))
        finally:
            connection.close()
        return jsonify({"clients": records})

    client = validate_client(request.get_json(silent=True))
    if client is None:
        return error("Provide a valid client record.", 400)
    connection = connect()
    try:
        if not client["clientId"]:
            client["clientId"] = next_client_id(connection)
        insert_client(connection, client)
        connection.commit()
    except IntegrityError:
        connection.rollback()
        return error("A client with that ID already exists.", 409)
    finally:
        connection.close()
    return jsonify({"client": client}), 201


@app.put("/api/clients/<client_id>")
def update_client(client_id):
    _, denied = clients_user()
    if denied:
        return denied
    client = validate_client(request.get_json(silent=True))
    if client is None:
        return error("Provide a valid client record.", 400)
    client["id"] = client_id
    connection = connect()
    try:
        if not client["clientId"]:
            client["clientId"] = next_client_id(connection)
        with connection.cursor() as cursor:
            cursor.execute(
                "UPDATE clients SET client_id=%s, name=%s, company=%s, address=%s, mobile=%s, "
                "designation=%s, payment_terms=%s "
                "WHERE id=%s AND archived_at IS NULL",
                (
                    client["clientId"], client["name"], client["company"], client["address"],
                    client["mobile"], client["designation"], client["paymentTerms"],
                    client_id,
                ),
            )
            updated = cursor.rowcount
            if updated:
                save_client_purchased_items(cursor, client_id, client["purchased"])
                cursor.execute("SELECT quotation_count FROM clients WHERE id=%s", (client_id,))
                client["quotations"] = cursor.fetchone()["quotation_count"]
        connection.commit()
    except IntegrityError:
        connection.rollback()
        return error("A client with that ID already exists.", 409)
    finally:
        connection.close()
    if not updated:
        return error("Client not found.", 404)
    return jsonify({"client": client})


@app.delete("/api/clients/<client_id>")
def delete_client(client_id):
    _, denied = clients_user()
    if denied:
        return denied
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                "UPDATE clients SET archived_at=CURRENT_TIMESTAMP WHERE id=%s AND archived_at IS NULL",
                (client_id,),
            )
            archived = cursor.rowcount
        connection.commit()
    finally:
        connection.close()
    if not archived:
        return error("Client not found.", 404)
    return jsonify({"ok": True})


@app.post("/api/clients/<client_id>/restore")
def restore_client(client_id):
    _, denied = clients_user()
    if denied:
        return denied
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                "UPDATE clients SET archived_at=NULL WHERE id=%s AND archived_at IS NOT NULL",
                (client_id,),
            )
            restored = cursor.rowcount
        connection.commit()
    finally:
        connection.close()
    if not restored:
        return error("Archived client not found.", 404)
    return jsonify({"ok": True})


@app.delete("/api/clients/<client_id>/permanent")
def permanently_delete_client(client_id):
    _, denied = clients_user()
    if denied:
        return denied
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                "DELETE FROM clients WHERE id=%s AND archived_at IS NOT NULL",
                (client_id,),
            )
            deleted = cursor.rowcount
        connection.commit()
    finally:
        connection.close()
    if not deleted:
        return error("Archived client not found.", 404)
    return jsonify({"ok": True})


@app.post("/api/clients/import")
def import_clients():
    _, denied = clients_user()
    if denied:
        return denied
    data = request.get_json(silent=True)
    records = data.get("clients") if isinstance(data, dict) else None
    if not isinstance(records, list) or len(records) > 10000:
        return error("Provide a valid list of client records.", 400)
    clients_to_import = [validate_client(record) for record in records]
    if any(client is None for client in clients_to_import):
        return error("Client import contains an invalid record.", 400)
    used_public_ids = {client["clientId"] for client in clients_to_import if client["clientId"]}
    next_public_id = 1
    for client in clients_to_import:
        if not client["clientId"]:
            while str(next_public_id) in used_public_ids:
                next_public_id += 1
            client["clientId"] = str(next_public_id)
            used_public_ids.add(client["clientId"])
            next_public_id += 1
    ids = [client["id"] for client in clients_to_import]
    public_ids = [client["clientId"] for client in clients_to_import]
    if len(set(ids)) != len(ids) or len(set(public_ids)) != len(public_ids):
        return error("Client import contains duplicate IDs.", 400)

    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT id FROM clients LIMIT 1 FOR UPDATE")
            if cursor.fetchone():
                connection.rollback()
                return error("Clients already exist in the database.", 409)
        for client in clients_to_import:
            insert_client(connection, client)
        connection.commit()
    except IntegrityError:
        connection.rollback()
        return error("Client import contains duplicate IDs.", 409)
    finally:
        connection.close()
    return jsonify({"clients": clients_to_import}), 201


def inventory_user(require_write=False):
    user = current_user()
    if not user:
        return None, error("Sign in to access inventory.", 401)
    access = normalized_access(user.get("access"))
    if user["role"] != "admin":
        allowed = access.get("inventory") if require_write else access.get("inventory") or access.get("quotation")
        if not allowed:
            return None, error("Inventory access required.", 403)
    return user, None


def inventory_from_connection(connection):
    with connection.cursor() as cursor:
        cursor.execute("SELECT data FROM inventory_items ORDER BY sort_order, id")
        items = cursor.fetchall()
        cursor.execute("SELECT id, name FROM inventory_suppliers ORDER BY name")
        suppliers = cursor.fetchall()
    return {
        "items": [json.loads(item["data"]) if isinstance(item["data"], str) else item["data"] for item in items],
        "suppliers": suppliers,
    }


def replace_inventory(connection, inventory):
    with connection.cursor() as cursor:
        cursor.execute("DELETE FROM inventory_items")
        cursor.execute("DELETE FROM inventory_suppliers")
        for index, item in enumerate(inventory["items"]):
            cursor.execute(
                "INSERT INTO inventory_items (id, sku, sort_order, data) VALUES (%s, %s, %s, %s)",
                (item["id"], item["sku"].strip(), index, json.dumps(item, ensure_ascii=False)),
            )
        for supplier in inventory["suppliers"]:
            cursor.execute(
                "INSERT INTO inventory_suppliers (id, name) VALUES (%s, %s)",
                (supplier["id"], supplier["name"]),
            )


@app.get("/api/inventory")
def list_inventory():
    _, denied = inventory_user()
    if denied:
        return denied
    connection = connect()
    try:
        inventory = inventory_from_connection(connection)
    finally:
        connection.close()
    return jsonify(inventory)


@app.put("/api/inventory")
def save_inventory():
    _, denied = inventory_user(require_write=True)
    if denied:
        return denied
    inventory = validate_inventory(request.get_json(silent=True))
    if inventory is None:
        return error("Provide valid inventory items and suppliers.", 400)
    connection = connect()
    try:
        replace_inventory(connection, inventory)
        connection.commit()
    except IntegrityError:
        connection.rollback()
        return error("Inventory contains a duplicate SKU or supplier name.", 409)
    finally:
        connection.close()
    return jsonify(inventory)


@app.post("/api/inventory/import")
def import_inventory():
    _, denied = inventory_user(require_write=True)
    if denied:
        return denied
    inventory = validate_inventory(request.get_json(silent=True))
    if inventory is None:
        return error("Provide valid inventory items and suppliers.", 400)
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT id FROM inventory_items LIMIT 1 FOR UPDATE")
            if cursor.fetchone():
                connection.rollback()
                return error("Inventory already exists in the database.", 409)
        replace_inventory(connection, inventory)
        connection.commit()
    except IntegrityError:
        connection.rollback()
        return error("Inventory contains a duplicate SKU or supplier name.", 409)
    finally:
        connection.close()
    return jsonify(inventory), 201


@app.cli.command("create-admin")
def create_admin():
    """Create an administrator without putting credentials in source code."""
    init_database()
    name = click.prompt("Administrator name").strip()
    email = click.prompt("Administrator email").strip().lower()
    if not name or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise click.ClickException("Enter a name and a valid email address.")
    password = click.prompt("Administrator password", hide_input=True, confirmation_prompt=True)
    if len(password) < 12:
        raise click.ClickException("Use at least 12 characters for the administrator password.")
    user_id = str(uuid.uuid4())
    connection = connect()
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                "INSERT INTO users (id,name,email,password_hash,role,access) VALUES (%s,%s,%s,%s,'admin',%s)",
                (user_id, name, email, generate_password_hash(password), json.dumps({key: True for key in ACCESS_KEYS})),
            )
        connection.commit()
    except IntegrityError:
        connection.rollback()
        raise click.ClickException("That email already has an account.")
    finally:
        connection.close()
    click.echo("Administrator created.")


def serve_frontend(path):
    page_path = HTML_DIR / path
    is_page = Path(path).suffix.lower() == ".html"
    if is_page and not page_path.is_file():
        return error("Page not found.", 404)

    if is_page and path not in PUBLIC_PAGES:
        user = current_user()
        if not user:
            return redirect("/index.html")
        if path in ADMIN_PAGES and user["role"] != "admin":
            return redirect("/" + landing_page(user))
        required_access = next((key for key, page in WORKSPACE_PAGES.items() if page == path), None)
        if required_access and user["role"] != "admin":
            if not normalized_access(user.get("access")).get(required_access):
                return redirect("/" + landing_page(user))

    if is_page:
        response = send_from_directory(HTML_DIR, path)
        response.direct_passthrough = False
        user = current_user() if session.get("user_id") else None
        payload = json.dumps(public_user(user) if user else None).replace("</", "<\\/")
        html = response.get_data(as_text=True)
        html = html.replace("<head>", f"<head>\n  <script>window.__COLORWAYS_USER__={payload};</script>", 1)
        response.set_data(html)
        return response
    return send_from_directory(BASE_DIR, path)


@app.get("/<path:path>")
def frontend(path):
    if path.startswith("api/"):
        return error("API endpoint not found.", 404)
    return serve_frontend(path)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
