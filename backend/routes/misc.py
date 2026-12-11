import json
from datetime import date, datetime, time, timezone
from decimal import Decimal

from flask import Blueprint, Response, current_app, jsonify, request

from db import get_db, iso, now_str
from pdfgen import TERMS as DEFAULT_TERMS, build_logs_pdf
from security import (CATEGORY_LIST, actor_name, body, current_user, fail, log, notify, refresh_inventory_alerts,
                      email_login_otp_enabled, require, s, session_timeout_minutes, valid_id)

bp = Blueprint("misc", __name__, url_prefix="/api")
FOOTER_KEY = "pdf_footer"
TERMS_KEY = "quotation_terms"
CLIENT_ACTIVITIES = {"Opened Backup Email Draft": ("Administration", "Opened a Gmail draft addressed to the workspace owner.")}


@bp.get("/health")
def health():
    return jsonify(ok=True)


@bp.get("/logs")
@require(admin=True)
def logs():
    rows = get_db().all(
        "SELECT l.*, u.role AS actor_role FROM activity_logs l "
        "LEFT JOIN users u ON u.id = l.user_id ORDER BY l.logged_at DESC, l.id DESC LIMIT 3000")
    def audit_values(value):
        try:
            return json.loads(value) if value else None
        except (TypeError, ValueError):
            return None

    return jsonify(categories=CATEGORY_LIST + ["Other"],
                   logs=[{"id": str(r["id"]), "employee": r["employee"], "at": iso(r["logged_at"]), "activity": r["activity"],
                          "module": r["module"], "category": r["category"], "detail": r["detail"] or "",
                          "actorRole": r["actor_role"] or "admin",
                          "affectedType": r["affected_type"] or "",
                          "affectedId": r["affected_id"] or "",
                          "previousValues": audit_values(r["previous_values"]),
                          "updatedValues": audit_values(r["updated_values"]),
                          "outcome": r["outcome"] or "success",
                          "requestId": r["request_id"] or ""} for r in rows])


@bp.post("/logs/pdf")
@require(admin=True)
def export_logs_pdf():
    raw_ids = body().get("ids")
    if not isinstance(raw_ids, list) or not raw_ids or len(raw_ids) > 3000:
        fail("Select between 1 and 3000 activity log entries to export.")

    ids = []
    for raw_id in raw_ids:
        if isinstance(raw_id, bool) or not isinstance(raw_id, (int, str)) or not str(raw_id).isdigit():
            fail("One or more selected activity log IDs are invalid.")
        log_id = int(raw_id)
        if log_id <= 0 or log_id in ids:
            fail("Selected activity log IDs must be positive and unique.")
        ids.append(log_id)

    db = get_db()
    found = {}
    for start in range(0, len(ids), 500):
        chunk = ids[start:start + 500]
        placeholders = ", ".join(["%s"] * len(chunk))
        rows = db.all(
            "SELECT id, employee, logged_at, activity, category, module, detail "
            f"FROM activity_logs WHERE id IN ({placeholders})",
            chunk,
        )
        found.update({int(row["id"]): row for row in rows})
    if len(found) != len(ids):
        fail("One or more selected activity log entries are no longer available.", 404)

    entries = [{
        "employee": found[log_id]["employee"], "at": iso(found[log_id]["logged_at"]),
        "activity": found[log_id]["activity"], "category": found[log_id]["category"],
        "module": found[log_id]["module"], "detail": found[log_id]["detail"] or "",
    } for log_id in ids]
    filename = f"ActivityLog_{datetime.now().strftime('%Y-%m-%d')}.pdf"
    return Response(
        build_logs_pdf(entries),
        mimetype="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@bp.get("/dashboard")
@require(admin=True)
def dashboard():
    db = get_db()
    from routes.sales import overview as sales_overview

    inventory = db.one(
        "SELECT COUNT(*) AS items, "
        "COALESCE(SUM(CASE WHEN stock > 0 THEN 1 ELSE 0 END), 0) AS in_stock, "
        "COALESCE(SUM(CASE WHEN stock > 0 AND stock <= threshold THEN 1 ELSE 0 END), 0) AS low_stock, "
        "COALESCE(SUM(CASE WHEN stock <= 0 THEN 1 ELSE 0 END), 0) AS out_of_stock, "
        "COALESCE(SUM(stock * supplier_price), 0) AS stock_value FROM inventory_items")
    logs = db.all(
        "SELECT l.id, l.employee, l.logged_at, l.activity, l.module, l.detail, u.role AS actor_role "
        "FROM activity_logs l LEFT JOIN users u ON u.id = l.user_id "
        "ORDER BY l.logged_at DESC, l.id DESC LIMIT 3000")
    quotations = db.all(
        "SELECT id, quotation_no, company, client, total, status, saved_at FROM quotations "
        "ORDER BY saved_at DESC, id DESC LIMIT 10")
    return jsonify(
        sales=sales_overview(db),
        inventory={
            "items": int(inventory["items"]), "inStock": int(inventory["in_stock"]),
            "lowStock": int(inventory["low_stock"]), "outOfStock": int(inventory["out_of_stock"]),
            "stockValue": float(inventory["stock_value"] or 0),
        },
        logs=[{
            "id": str(row["id"]), "employee": row["employee"], "at": iso(row["logged_at"]),
            "activity": row["activity"], "module": row["module"], "detail": row["detail"] or "",
            "actorRole": row["actor_role"] or "admin",
        } for row in logs],
        quotations=[{
            "id": str(row["id"]), "quotationNo": row["quotation_no"], "company": row["company"],
            "client": row["client"], "total": float(row["total"] or 0), "status": row["status"],
            "savedAt": iso(row["saved_at"]),
        } for row in quotations],
    )


@bp.post("/logs")
@require()
def client_log():
    activity = s(body(), "activity")
    if activity not in CLIENT_ACTIVITIES:
        fail("Unknown activity.")
    module, detail = CLIENT_ACTIVITIES[activity]
    log(activity, module, detail)
    return jsonify(ok=True)


def _footer(db):
    row = db.one("SELECT setting_value AS v FROM app_settings WHERE setting_key = %s", (FOOTER_KEY,))
    try:
        data = json.loads(row["v"]) if row else {}
    except ValueError:
        data = {}
    align = data.get("align") if data.get("align") in ("left", "center", "right") else "center"
    return {"text": str(data.get("text", ""))[:300], "align": align, "pageNumbers": data.get("pageNumbers", True) is not False}


@bp.get("/settings/footer")
@require()
def get_footer():
    return jsonify(footer=_footer(get_db()))


@bp.put("/settings/footer")
@require(admin=True)
def set_footer():
    db, data = get_db(), body()
    footer = {"text": s(data, "text", 300), "align": s(data, "align") or "center", "pageNumbers": bool(data.get("pageNumbers"))}
    if footer["align"] not in ("left", "center", "right"):
        fail("Choose left, center or right.")
    value = json.dumps(footer)
    if db.one("SELECT setting_key FROM app_settings WHERE setting_key = %s", (FOOTER_KEY,)):
        db.run("UPDATE app_settings SET setting_value = %s WHERE setting_key = %s", (value, FOOTER_KEY))
    else:
        db.run("INSERT INTO app_settings (setting_key, setting_value) VALUES (%s, %s)", (FOOTER_KEY, value))
    log("Updated PDF Footer", "Administration", "Updated the footer printed on quotation PDFs.")
    notify("settings", "Quotation PDF footer updated", f"{actor_name()} changed the PDF footer.", "settings.php",
           target_type="settings", target_id="footer")
    return jsonify(footer=footer)


def _terms(db):
    row = db.one("SELECT setting_value AS v FROM app_settings WHERE setting_key = %s", (TERMS_KEY,))
    if not row:
        return list(DEFAULT_TERMS)
    try:
        saved = json.loads(row["v"])
    except (TypeError, ValueError):
        return list(DEFAULT_TERMS)
    if not isinstance(saved, list):
        return list(DEFAULT_TERMS)
    terms = [line.strip() for line in saved if isinstance(line, str) and line.strip()]
    return terms or list(DEFAULT_TERMS)


@bp.get("/settings/terms")
@require()
def get_terms():
    return jsonify(terms=_terms(get_db()))


@bp.put("/settings/terms")
@require(admin=True)
def set_terms():
    db = get_db()
    text = s(body(), "text", 2000, True, "terms and conditions")
    terms = [line.strip() for line in text.splitlines() if line.strip()]
    if len(terms) > 30:
        fail("Terms and conditions cannot have more than 30 lines.")
    value = json.dumps(terms, ensure_ascii=False)
    if db.one("SELECT setting_key FROM app_settings WHERE setting_key = %s", (TERMS_KEY,)):
        db.run("UPDATE app_settings SET setting_value = %s WHERE setting_key = %s", (value, TERMS_KEY))
    else:
        db.run("INSERT INTO app_settings (setting_key, setting_value) VALUES (%s, %s)", (TERMS_KEY, value))
    log("Updated Quotation Terms", "Administration", "Updated quotation terms and conditions.")
    notify("settings", "Quotation terms updated", f"{actor_name()} updated quotation terms and conditions.", "settings.php",
           target_type="settings", target_id="terms")
    return jsonify(terms=terms)


def _mysql_identifier(name):
    return "`" + name.replace("`", "``") + "`"


def _mysql_value(value):
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "1" if value else "0"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, (float, Decimal)):
        return str(value)
    if isinstance(value, datetime):
        value = value.isoformat(sep=" ")
    elif isinstance(value, (date, time)):
        value = value.isoformat()
    if isinstance(value, (bytes, bytearray, memoryview)):
        return "X'" + bytes(value).hex() + "'"
    if isinstance(value, str):
        if not value:
            return "''"
        return "CONVERT(X'" + value.encode("utf-8").hex() + "' USING utf8mb4)"
    raise TypeError(f"Unsupported database value type in backup: {type(value).__name__}")


def _mysql_backup(db, database_name):
    # Authentication has already queried this connection, which starts a transaction.
    db.commit()
    cursor = db.raw.cursor()
    try:
        cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        cursor.execute("START TRANSACTION WITH CONSISTENT SNAPSHOT")
    finally:
        cursor.close()

    tables = db.all(
        "SELECT TABLE_NAME AS table_name FROM information_schema.tables "
        "WHERE table_schema = %s AND table_type = 'BASE TABLE' ORDER BY TABLE_NAME",
        (database_name,),
    )
    lines = [
        "-- Colorways full database backup",
        f"-- Exported at {datetime.now(timezone.utc).isoformat()}",
        f"CREATE DATABASE IF NOT EXISTS {_mysql_identifier(database_name)} "
        "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;",
        f"USE {_mysql_identifier(database_name)};",
        "SET FOREIGN_KEY_CHECKS=0;",
        "",
    ]
    for table_row in tables:
        table_name = table_row["table_name"]
        identifier = _mysql_identifier(table_name)
        definition = db.one(f"SHOW CREATE TABLE {identifier}")
        create_statement = next(
            (value for key, value in definition.items() if key.lower().startswith("create ")),
            None,
        )
        if not create_statement:
            raise RuntimeError(f"Could not read the definition for table {table_name}.")
        lines.extend([f"DROP TABLE IF EXISTS {identifier};", create_statement + ";"])

        rows = db.all(f"SELECT * FROM {identifier}")
        if rows:
            columns = list(rows[0])
            column_list = ", ".join(_mysql_identifier(column) for column in columns)
            for row in rows:
                values = ", ".join(_mysql_value(row[column]) for column in columns)
                lines.append(f"INSERT INTO {identifier} ({column_list}) VALUES ({values});")
        lines.append("")

    lines.extend(["SET FOREIGN_KEY_CHECKS=1;", ""])
    return "\n".join(lines)


@bp.get("/backup")
@require("database_backup")
def backup():
    db = get_db()
    if db.engine == "mysql":
        dump = _mysql_backup(db, current_app.config["MYSQL_DATABASE"])
    else:
        dump = "\n".join(db.raw.iterdump()) + "\n"

    log("Downloaded Backup", "Administration", "Downloaded a full SQL database backup.")
    filename = f"colorways-backup-{datetime.now(timezone.utc).date().isoformat()}.sql"
    return Response(
        dump,
        mimetype="application/sql",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------- idle sign-out (administrator sets it)

@bp.get("/settings/session")
@require(admin=True)
def get_session_settings():
    return jsonify(sessionTimeout=session_timeout_minutes())


@bp.put("/settings/session")
@require(admin=True)
def set_session_settings():
    db = get_db()
    minutes = body().get("sessionTimeout")
    try:
        minutes = int(minutes)
    except (TypeError, ValueError):
        fail("Enter the timeout in whole minutes.")
    if minutes != 0 and not 1 <= minutes <= 720:
        fail("Use 1 to 720 minutes, or 0 to turn the idle timeout off.")
    before = session_timeout_minutes()
    if db.one("SELECT setting_key FROM app_settings WHERE setting_key = %s", ("session_timeout",)):
        db.run("UPDATE app_settings SET setting_value = %s WHERE setting_key = %s", (str(minutes), "session_timeout"))
    else:
        db.run("INSERT INTO app_settings (setting_key, setting_value) VALUES (%s, %s)", ("session_timeout", str(minutes)))
    show = lambda m: f"{m} minute(s)" if m else "off"
    log("Updated Session Timeout", "Administration", f"Idle sign-out changed from {show(before)} to {show(minutes)}.")
    notify("settings", "Session timeout updated", f"{actor_name()} changed idle sign-out from {show(before)} to {show(minutes)}.",
           "settings.php", target_type="settings", target_id="timeout")
    return jsonify(sessionTimeout=minutes)


@bp.get("/settings/security")
@require(admin=True)
def get_security_settings():
    return jsonify(emailLoginOtp=email_login_otp_enabled())


@bp.put("/settings/security")
@require(admin=True)
def set_security_settings():
    db, data = get_db(), body()
    enabled = data.get("emailLoginOtp")
    if not isinstance(enabled, bool):
        fail("Choose whether email sign-in verification is enabled.")
    before = email_login_otp_enabled()
    value = "1" if enabled else "0"
    if db.one("SELECT setting_key FROM app_settings WHERE setting_key = %s", ("email_login_otp",)):
        db.run("UPDATE app_settings SET setting_value = %s WHERE setting_key = %s", (value, "email_login_otp"))
    else:
        db.run("INSERT INTO app_settings (setting_key, setting_value) VALUES (%s, %s)", ("email_login_otp", value))
    if enabled != before:
        db.run("DELETE FROM trusted_devices")
        status = "enabled" if enabled else "disabled"
        log("Updated Sign-in Security", "Administration", f"Email sign-in verification was {status}.")
        notify("settings", "Sign-in security updated", f"{actor_name()} {status} email sign-in verification.", "settings.php",
               target_type="settings", target_id="security")
    return jsonify(emailLoginOtp=enabled)


# ---------------------------------------------------------------- notifications (bell)

def _mine():
    me = current_user()
    if me["role"] == "admin":
        return "(user_id IS NULL OR user_id = %s)", (me["id"],)
    return "user_id = %s", (me["id"],)


@bp.get("/notifications")
@require()
def notifications():
    refresh_inventory_alerts()
    where, params = _mine()
    db = get_db()
    rows = db.all(f"SELECT * FROM notifications WHERE {where} ORDER BY id DESC LIMIT 10", params)
    unread_rows = db.all(
        f"SELECT * FROM notifications WHERE {where} AND read_at IS NULL ORDER BY id DESC", params)

    def serialize(rows):
        return [
            {"id": str(r["id"]), "kind": r["kind"], "title": r["title"], "message": r["message"] or "", "link": r["link"],
             "createdAt": iso(r["created_at"]), "read": r["read_at"] is not None}
            for r in rows
        ]

    return jsonify(unread=len(unread_rows), notifications=serialize(rows),
                   unreadNotifications=serialize(unread_rows))


@bp.post("/notifications/read")
@require()
def mark_read():
    where, params = _mine()
    raw_body = request.get_data(cache=True)
    data = body() if raw_body else {}
    notification_id = data.get("id")
    if notification_id is None:
        get_db().run(f"UPDATE notifications SET read_at = %s WHERE {where} AND read_at IS NULL",
                     (now_str(),) + params)
    else:
        notification_id = valid_id(notification_id)
        get_db().run(
            f"UPDATE notifications SET read_at = %s WHERE id = %s AND {where} AND read_at IS NULL",
            (now_str(), notification_id) + params)
    return jsonify(ok=True)