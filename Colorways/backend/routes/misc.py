import json
from datetime import datetime, timezone

from flask import Blueprint, jsonify

from db import get_db, iso, num
from security import body, fail, log, require, s

bp = Blueprint("misc", __name__, url_prefix="/api")
FOOTER_KEY = "pdf_footer"
CLIENT_ACTIVITIES = {"Opened Backup Email Draft": ("Administration", "Opened a Gmail draft addressed to the workspace owner.")}


@bp.get("/health")
def health():
    return jsonify(ok=True)


@bp.get("/logs")
@require(admin=True)
def logs():
    rows = get_db().all("SELECT * FROM activity_logs ORDER BY logged_at DESC, id DESC LIMIT 1000")
    return jsonify(logs=[{"id": str(r["id"]), "employee": r["employee"], "at": iso(r["logged_at"]), "activity": r["activity"],
                          "module": r["module"], "detail": r["detail"] or ""} for r in rows])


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
    return jsonify(footer=footer)


@bp.get("/backup")
@require(admin=True)
def backup():
    from routes import clients, quotations
    db = get_db()
    inv = db.all("SELECT i.*, sp.name AS supplier_name FROM inventory_items i LEFT JOIN suppliers sp ON sp.id = i.supplier_id ORDER BY i.sort_order, i.id")
    payload = {
        "app": "Colorways Quotation System", "version": 2, "exportedAt": datetime.now(timezone.utc).isoformat(),
        "quotations": quotations.load_all(db), "clients": clients.serialize_all(db),
        "products": [{k: (num(v) if k.endswith(("price", "markup")) else v) for k, v in r.items() if k != "image"} for r in inv],
        "suppliers": [r["name"] for r in db.all("SELECT name FROM suppliers ORDER BY id")],
        "presets": [{"name": r["name"], "items": json.loads(r["items"])} for r in db.all("SELECT * FROM presets")],
    }
    log("Downloaded Backup", "Administration",
        f"Downloaded a backup with {len(payload['quotations'])} quotation(s) and {len(payload['products'])} product(s).")
    return jsonify(payload)
