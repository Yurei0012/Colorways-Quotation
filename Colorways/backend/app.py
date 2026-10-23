import json
import os
import threading
from contextlib import contextmanager
from datetime import timedelta
from pathlib import Path

import mysql.connector
from dotenv import load_dotenv
from flask import Flask, jsonify, redirect, request, send_from_directory, session
from mysql.connector import Error
from werkzeug.exceptions import HTTPException, InternalServerError
from werkzeug.security import check_password_hash, generate_password_hash


BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

app = Flask(__name__)
app.config.update(
    SECRET_KEY=os.getenv("FLASK_SECRET_KEY") or os.urandom(32),
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.getenv("FLASK_COOKIE_SECURE", "false").lower() == "true",
    PERMANENT_SESSION_LIFETIME=timedelta(hours=12),
    MAX_CONTENT_LENGTH=4 * 1024 * 1024,
)

DB_CONFIG = {
    "host": os.getenv("MYSQL_HOST", "127.0.0.1"),
    "port": int(os.getenv("MYSQL_PORT", "3306")),
    "user": os.getenv("MYSQL_USER", "root"),
    "password": os.getenv("MYSQL_PASSWORD", ""),
    "database": os.getenv("MYSQL_DATABASE", "colorways_quotation"),
    "charset": "utf8mb4",
    "use_unicode": True,
}

STATE_KEYS = {
    "colorways.employees",
    "colorways.logs",
    "colorways.clients.v2",
    "colorways.inventory",
    "colorways.suppliers",
    "colorways.quotations",
    "colorways.quotation.presets",
    "colorways.products",
    "colorways.pdfFooter",
}
COLLECTION_KEYS = {
    "colorways.employees": "employees",
    "colorways.logs": "logs",
    "colorways.clients.v2": "clients",
    "colorways.inventory": "inventory",
    "colorways.suppliers": "suppliers",
    "colorways.quotations": "quotations",
    "colorways.quotation.presets": "quotation_presets",
    "colorways.products": "products",
}
_database_initialized = False
_database_init_lock = threading.Lock()


def connect(database=True):
    config = DB_CONFIG.copy()
    if not database:
        config.pop("database")
    return mysql.connector.connect(**config)


@contextmanager
def db_cursor(commit=False):
    connection = connect()
    cursor = connection.cursor(dictionary=True)
    try:
        yield connection, cursor
        if commit:
            connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        cursor.close()
        connection.close()


def initialize_database():
    connection = connect(database=False)
    cursor = connection.cursor()
    try:
        database_name = DB_CONFIG["database"].replace("`", "``")
        cursor.execute(
            f"CREATE DATABASE IF NOT EXISTS `{database_name}` "
            "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
        )
    finally:
        cursor.close()
        connection.close()

    with db_cursor(commit=True) as (_, cursor):
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS admins (
                id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(80) NOT NULL UNIQUE,
                display_name VARCHAR(120) NOT NULL,
                email VARCHAR(190) NOT NULL DEFAULT '',
                password_hash VARCHAR(255) NOT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                    ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB
            """
        )
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS app_state (
                state_key VARCHAR(100) NOT NULL PRIMARY KEY,
                state_value LONGTEXT NOT NULL,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                    ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB
            """
        )
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS archive_entries (
                id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
                collection_name VARCHAR(80) NOT NULL,
                record_id VARCHAR(190) NOT NULL,
                payload LONGTEXT NOT NULL,
                deleted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_archive_collection (collection_name),
                INDEX idx_archive_deleted (deleted_at)
            ) ENGINE=InnoDB
            """
        )
        cursor.execute("SELECT id FROM admins WHERE username = %s LIMIT 1", ("Admin",))
        if cursor.fetchone() is None:
            initial_password = os.getenv("ADMIN_PASSWORD")
            if not initial_password:
                raise RuntimeError("Set ADMIN_PASSWORD in the Colorways .env file before the first run.")
            cursor.execute(
                "INSERT INTO admins (username, display_name, email, password_hash) "
                "VALUES (%s, %s, %s, %s)",
                (
                    "Admin",
                    "Admin",
                    os.getenv("ADMIN_EMAIL", ""),
                    generate_password_hash(initial_password),
                ),
            )


@app.before_request
def ensure_database():
    global _database_initialized
    if not request.path.startswith("/api/") or _database_initialized:
        return None
    with _database_init_lock:
        if not _database_initialized:
            initialize_database()
            _database_initialized = True
    return None


def admin_required():
    return bool(session.get("admin_id"))


def json_error(message, status):
    return jsonify({"error": message}), status


def decode_json(value):
    return json.loads(value) if isinstance(value, str) else value


@app.errorhandler(Error)
def handle_database_error(error):
    app.logger.exception("MySQL operation failed")
    return json_error("The database operation failed. Check the Flask server logs.", 503)


@app.errorhandler(RuntimeError)
def handle_configuration_error(error):
    app.logger.error("%s", error)
    return json_error(str(error), 503)


@app.errorhandler(413)
def handle_large_request(_error):
    return json_error("Request data is too large.", 413)


@app.errorhandler(Exception)
def handle_unexpected_error(error):
    if isinstance(error, HTTPException):
        if request.path.startswith("/api/"):
            return json_error(error.description, error.code)
        return error

    if request.path.startswith("/api/"):
        app.logger.exception("Unexpected API error")
        return json_error("An unexpected server error occurred.", 500)

    app.logger.exception("Unexpected server error")
    return InternalServerError()


@app.get("/")
def home():
    return redirect("/html/index.html")


@app.get("/html/<path:filename>")
def html_file(filename):
    return send_from_directory(BASE_DIR / "html", filename)


@app.get("/css/<path:filename>")
def css_file(filename):
    return send_from_directory(BASE_DIR / "css", filename)


@app.get("/js/<path:filename>")
def js_file(filename):
    return send_from_directory(BASE_DIR / "js", filename)


@app.get("/Images/<path:filename>")
def image_file(filename):
    return send_from_directory(BASE_DIR / "Images", filename)


@app.get("/api/health")
def health():
    with db_cursor() as (_, cursor):
        cursor.execute("SELECT 1 AS ready")
        cursor.fetchone()
    return jsonify({"status": "ok", "database": "connected"})


@app.post("/api/auth/login")
def login():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return json_error("Enter your account and password.", 400)

    username = str(body.get("account", "")).strip()
    password = body.get("password")
    if not username or not isinstance(password, str):
        return json_error("Enter your account and password.", 400)

    with db_cursor() as (_, cursor):
        cursor.execute(
            "SELECT id, username, display_name, email, password_hash "
            "FROM admins WHERE LOWER(username) = LOWER(%s) LIMIT 1",
            (username,),
        )
        admin = cursor.fetchone()

    if not admin or not check_password_hash(admin["password_hash"], password):
        return json_error("Incorrect account or password.", 401)

    session.clear()
    session.permanent = True
    session["admin_id"] = admin["id"]
    return jsonify({
        "id": admin["id"],
        "username": admin["username"],
        "name": admin["display_name"],
        "email": admin["email"],
        "role": "admin",
    }), 200


@app.post("/api/auth/logout")
def logout():
    session.clear()
    return jsonify({"status": "ok"})


@app.get("/api/auth/me")
def current_admin():
    if not admin_required():
        return json_error("Sign in is required.", 401)
    with db_cursor() as (_, cursor):
        cursor.execute(
            "SELECT id, username, display_name, email FROM admins WHERE id = %s",
            (session["admin_id"],),
        )
        admin = cursor.fetchone()
    if not admin:
        session.clear()
        return json_error("Administrator account not found.", 401)
    return jsonify({
        "id": admin["id"],
        "username": admin["username"],
        "name": admin["display_name"],
        "email": admin["email"],
        "role": "admin",
    })


@app.put("/api/auth/profile")
def update_profile():
    if not admin_required():
        return json_error("Sign in is required.", 401)
    body = request.get_json(silent=True) or {}
    name = str(body.get("name", "")).strip()
    email = str(body.get("email", "")).strip()
    if not name or len(name) > 120 or len(email) > 190:
        return json_error("Enter a valid name and email address.", 400)
    with db_cursor(commit=True) as (_, cursor):
        cursor.execute(
            "UPDATE admins SET display_name = %s, email = %s WHERE id = %s",
            (name, email, session["admin_id"]),
        )
    return jsonify({"name": name, "email": email})


@app.put("/api/auth/password")
def update_password():
    if not admin_required():
        return json_error("Sign in is required.", 401)
    body = request.get_json(silent=True) or {}
    current = body.get("currentPassword")
    new_password = body.get("newPassword")
    with db_cursor() as (_, cursor):
        cursor.execute("SELECT password_hash FROM admins WHERE id = %s", (session["admin_id"],))
        admin = cursor.fetchone()
    if not admin or not isinstance(current, str) or not check_password_hash(admin["password_hash"], current):
        return json_error("That isn't your current password.", 400)
    if not isinstance(new_password, str) or len(new_password) < 8:
        return json_error("Use a password with at least 8 characters.", 400)
    with db_cursor(commit=True) as (_, cursor):
        cursor.execute(
            "UPDATE admins SET password_hash = %s WHERE id = %s",
            (generate_password_hash(new_password), session["admin_id"]),
        )
    return jsonify({"status": "ok"})


@app.post("/api/auth/forgot-password")
def forgot_password():
    return json_error("Password reset is not configured. Sign in and change it in Settings.", 501)


@app.post("/api/auth/reset-password")
def reset_password():
    return json_error("Password reset is not configured. Sign in and change it in Settings.", 501)


@app.get("/api/state")
def get_state():
    if not admin_required():
        return json_error("Sign in is required.", 401)
    with db_cursor() as (_, cursor):
        cursor.execute("SELECT state_key, state_value FROM app_state")
        state = {row["state_key"]: decode_json(row["state_value"]) for row in cursor.fetchall()}
    return jsonify(state)


@app.put("/api/state/<path:state_key>")
def save_state(state_key):
    if not admin_required():
        return json_error("Sign in is required.", 401)
    if state_key not in STATE_KEYS:
        return json_error("This application data key is not allowed.", 404)
    body = request.get_json(silent=True)
    if body is None or "value" not in body:
        return json_error("A JSON value is required.", 400)

    serialized = json.dumps(body["value"], ensure_ascii=False, separators=(",", ":"))
    collection = COLLECTION_KEYS.get(state_key)
    with db_cursor(commit=True) as (_, cursor):
        cursor.execute("SELECT state_value FROM app_state WHERE state_key = %s FOR UPDATE", (state_key,))
        previous_row = cursor.fetchone()
        previous = decode_json(previous_row["state_value"]) if previous_row else []
        current = body["value"]
        if collection and isinstance(previous, list) and isinstance(current, list):
            retained_ids = {str(record.get("id")) for record in current if isinstance(record, dict) and record.get("id") is not None}
            for record in previous:
                if not isinstance(record, dict) or record.get("id") is None:
                    continue
                if str(record["id"]) not in retained_ids:
                    cursor.execute(
                        "INSERT INTO archive_entries (collection_name, record_id, payload) VALUES (%s, %s, %s)",
                        (collection, str(record["id"]), json.dumps(record, ensure_ascii=False)),
                    )
        cursor.execute(
            "INSERT INTO app_state (state_key, state_value) VALUES (%s, %s) "
            "ON DUPLICATE KEY UPDATE state_value = VALUES(state_value)",
            (state_key, serialized),
        )
    return jsonify({"status": "saved"})


@app.get("/api/archive")
def get_archive():
    if not admin_required():
        return json_error("Sign in is required.", 401)
    with db_cursor() as (_, cursor):
        cursor.execute(
            "SELECT id, collection_name, record_id, payload, deleted_at "
            "FROM archive_entries ORDER BY deleted_at DESC, id DESC"
        )
        records = cursor.fetchall()
    return jsonify([
        {
            **record,
            "payload": decode_json(record["payload"]),
            "deleted_at": record["deleted_at"].isoformat(),
        }
        for record in records
    ])


@app.post("/api/archive/<int:archive_id>/restore")
def restore_archive(archive_id):
    if not admin_required():
        return json_error("Sign in is required.", 401)
    with db_cursor(commit=True) as (_, cursor):
        cursor.execute("SELECT * FROM archive_entries WHERE id = %s FOR UPDATE", (archive_id,))
        entry = cursor.fetchone()
        if not entry:
            return json_error("Archived record not found.", 404)
        state_key = next(
            (key for key, collection in COLLECTION_KEYS.items() if collection == entry["collection_name"]),
            None,
        )
        if not state_key:
            return json_error("Archived record collection is not restorable.", 400)
        cursor.execute("SELECT state_value FROM app_state WHERE state_key = %s FOR UPDATE", (state_key,))
        state_row = cursor.fetchone()
        current = decode_json(state_row["state_value"]) if state_row else []
        restored = decode_json(entry["payload"])
        if not isinstance(current, list):
            current = []
        if not any(isinstance(record, dict) and str(record.get("id")) == entry["record_id"] for record in current):
            current.append(restored)
        cursor.execute(
            "INSERT INTO app_state (state_key, state_value) VALUES (%s, %s) "
            "ON DUPLICATE KEY UPDATE state_value = VALUES(state_value)",
            (state_key, json.dumps(current, ensure_ascii=False, separators=(",", ":"))),
        )
        cursor.execute("DELETE FROM archive_entries WHERE id = %s", (archive_id,))
    return jsonify({"status": "restored", "stateKey": state_key})


@app.delete("/api/archive/<int:archive_id>")
def hard_delete_archive(archive_id):
    if not admin_required():
        return json_error("Sign in is required.", 401)
    with db_cursor(commit=True) as (_, cursor):
        cursor.execute("DELETE FROM archive_entries WHERE id = %s", (archive_id,))
        if cursor.rowcount == 0:
            return json_error("Archived record not found.", 404)
    return jsonify({"status": "deleted"})


@app.get("/api/")
def api_home():
    return jsonify({"message": "Colorways backend is running."})


if __name__ == "__main__":
    app.run(host=os.getenv("HOST", "127.0.0.1"), port=int(os.getenv("PORT", "5000")), debug=False)
