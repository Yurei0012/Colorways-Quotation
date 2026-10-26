import json
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from flask import Blueprint, jsonify

from db import IntegrityError, get_db, iso, now_str, num
from routes import archive
from security import actor_name, body, current_user, fail, has_access, log, require, s, to_int, to_money, valid_id

bp = Blueprint("quotations", __name__, url_prefix="/api")
STATUSES = ["Not Ordered", "Ordered", "Sent", "Pending"]


def long_date(value):
    d = datetime.strptime(str(value)[:10], "%Y-%m-%d")
    return f"{d:%B} {d.day}, {d.year}"


def serialize(r, items):
    return {
        "id": str(r["id"]), "quotationNo": r["quotation_no"], "clientId": str(r["client_id"]) if r["client_id"] else "",
        "client": r["client"], "company": r["company"], "contact": r["contact"], "address": r["address"] or "—",
        "mobile": r["mobile"], "designation": r["designation"], "payment": r["payment"], "wholesale": bool(r["wholesale"]),
        "total": num(r["total"]), "status": r["status"], "date": long_date(r["quote_date"]),
        "validUntil": long_date(r["valid_until"]), "savedDate": iso(r["saved_at"]), "createdAt": iso(r["saved_at"]),
        "createdBy": r["created_by"], "revisionRequest": r["revision_request"] or "",
        "items": [{"itemId": str(i["item_id"]) if i["item_id"] else "", "name": i["name"], "brand": i["brand"], "uom": i["uom"],
                   "description": i["description"], "qty": int(i["qty"]), "unitPrice": num(i["unit_price"]),
                   "amount": num(i["amount"])} for i in items],
    }


def load_all(db, where="", params=()):
    rows = db.all(f"SELECT * FROM quotations {where} ORDER BY id DESC", params)
    by_q = {}
    for it in db.all("SELECT * FROM quotation_items ORDER BY quotation_id, line_no, id"):
        by_q.setdefault(it["quotation_id"], []).append(it)
    return [serialize(r, by_q.get(r["id"], [])) for r in rows]


@bp.get("/quotations")
@require("saved", "quotation")
def list_quotations():
    return jsonify(quotations=load_all(get_db()))


@bp.get("/quotations/<qid>")
@require("saved", "quotation")
def get_one(qid):
    found = load_all(get_db(), "WHERE id = %s", (valid_id(qid),))
    if not found:
        fail("That quotation no longer exists.", 404)
    return jsonify(quotation=found[0])


def _next_number(db):
    seq = db.one("SELECT setting_value AS v FROM app_settings WHERE setting_key = %s", ("quotation_seq",))
    used = db.one("SELECT MAX(CAST(quotation_no AS UNSIGNED)) AS m FROM quotations") if db.engine == "mysql" else \
        db.one("SELECT MAX(CAST(quotation_no AS INTEGER)) AS m FROM quotations")
    n = max(int(seq["v"]) if seq else 0, int(used["m"] or 0), 2394000000) + 1
    if seq:
        db.run("UPDATE app_settings SET setting_value = %s WHERE setting_key = %s", (str(n), "quotation_seq"))
    else:
        db.run("INSERT INTO app_settings (setting_key, setting_value) VALUES (%s, %s)", ("quotation_seq", str(n)))
    return str(n)


def _lines(db, data, previous=None):
    raw = data.get("items")
    if not isinstance(raw, list) or not raw:
        fail("Add at least one item before saving the quotation.")
    wholesale = bool(data.get("wholesale"))
    previous = previous or {}
    out = []
    for n, line in enumerate(raw[:500]):
        if not isinstance(line, dict):
            fail("An item in the quotation is invalid.")
        qty = to_int(line.get("qty"), "Quantity", 1, 1_000_000)
        sent = to_money(line.get("unitPrice"), "Unit price")
        stock = db.one("SELECT * FROM inventory_items WHERE id = %s", (line.get("itemId"),)) if str(line.get("itemId") or "").isdigit() else None
        price = sent
        if stock:
            live = Decimal(str(stock["wholesale_price"] if wholesale else stock["retail_price"]))
            # Keep an old saved price while editing; otherwise the inventory price is the truth.
            price = sent if previous.get(str(stock["id"])) == sent else live
        out.append({"item_id": stock["id"] if stock else None, "name": s(line, "name", 200, False) or (stock["name"] if stock else "Item"),
                    "brand": s(line, "brand", 120), "uom": s(line, "uom", 30), "description": s(line, "description", 255),
                    "qty": qty, "price": price, "amount": price * qty, "line_no": n})
    return out


def _save_items(db, qid, lines):
    db.run("DELETE FROM quotation_items WHERE quotation_id = %s", (qid,))
    for ln in lines:
        db.run("INSERT INTO quotation_items (quotation_id, line_no, item_id, name, brand, uom, description, qty, unit_price, amount) "
               "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
               (qid, ln["line_no"], ln["item_id"], ln["name"], ln["brand"], ln["uom"], ln["description"], ln["qty"],
                str(ln["price"]), str(ln["amount"])))


def _header(db, data):
    client = db.one("SELECT * FROM clients WHERE id = %s", (data.get("clientId"),)) if str(data.get("clientId") or "").isdigit() else None
    if not client:
        fail("Select a client before saving the quotation.")
    return client


@bp.post("/quotations")
@require("quotation")
def create():
    db, data = get_db(), body()
    client = _header(db, data)
    lines = _lines(db, data)
    total = sum((l["amount"] for l in lines), Decimal(0))
    today = datetime.now(timezone.utc).date()
    me = current_user()
    for attempt in range(5):
        number = _next_number(db)
        try:
            qid = db.run(
                "INSERT INTO quotations (quotation_no, client_id, client, company, contact, address, mobile, designation, payment, "
                "wholesale, total, status, quote_date, valid_until, saved_at, updated_at, created_by, created_by_id) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                (number, client["id"], client["name"], client["company"],
                 " · ".join(x for x in (client["name"], client["designation"]) if x), client["address"], client["mobile"],
                 client["designation"], client["payment_terms"] or "As agreed", int(bool(data.get("wholesale"))), str(total),
                 "Not Ordered", str(today), str(today + timedelta(days=30)), now_str(), now_str(), actor_name(me), me["id"]))
            break
        except IntegrityError:
            if attempt == 4:
                raise
    _save_items(db, qid, lines)
    log("Quotation Created", "Quotations", f"Saved quotation QT-{number} for {client['company']}.")
    return jsonify(quotation=load_all(db, "WHERE id = %s", (qid,))[0]), 201


@bp.put("/quotations/<qid>")
@require("quotation")
def update(qid):
    db, data, qid = get_db(), body(), valid_id(qid)
    row = db.one("SELECT * FROM quotations WHERE id = %s", (qid,))
    if not row:
        fail("This saved quotation no longer exists.", 404)
    client = _header(db, data)
    prev = {str(i["item_id"]): Decimal(str(i["unit_price"])) for i in
            db.all("SELECT item_id, unit_price FROM quotation_items WHERE quotation_id = %s", (qid,)) if i["item_id"]}
    lines = _lines(db, data, prev)
    total = sum((l["amount"] for l in lines), Decimal(0))
    same = lambda a, b: (a or "").strip() == (b or "").strip()
    contact = row["contact"] if (same(client["name"], row["client"]) and same(client["company"], row["company"])
                                 and same(client["designation"], row["designation"])) else \
        " · ".join(x for x in (client["name"], client["designation"]) if x)
    db.run("UPDATE quotations SET client_id=%s, client=%s, company=%s, contact=%s, address=%s, mobile=%s, designation=%s, "
           "payment=%s, wholesale=%s, total=%s, updated_at=%s WHERE id=%s",
           (client["id"], client["name"], client["company"], contact, client["address"], client["mobile"], client["designation"],
            client["payment_terms"] or "As agreed", int(bool(data.get("wholesale"))), str(total), now_str(), qid))
    _save_items(db, qid, lines)
    log("Quotation Updated", "Quotations", f"Updated quotation QT-{row['quotation_no']} for {client['company']}.")
    return jsonify(quotation=load_all(db, "WHERE id = %s", (qid,))[0])


def _existing(db, qid):
    row = db.one("SELECT * FROM quotations WHERE id = %s", (valid_id(qid),))
    if not row:
        fail("That quotation no longer exists.", 404)
    return row


@bp.patch("/quotations/<qid>/status")
@require("saved")
def set_status(qid):
    db = get_db()
    row, status = _existing(db, qid), s(body(), "status")
    if status not in STATUSES:
        fail("Choose a valid status.")
    db.run("UPDATE quotations SET status = %s, updated_at = %s WHERE id = %s", (status, now_str(), row["id"]))
    log("Updated Quotation Status", "Quotations", f"Changed QT-{row['quotation_no']} to {status}.")
    return jsonify(ok=True, status=status)


@bp.post("/quotations/<qid>/revision")
@require("saved", "quotation")
def revision(qid):
    db = get_db()
    row, note = _existing(db, qid), s(body(), "note", 500, True, "what needs to change")
    db.run("UPDATE quotations SET revision_request = %s, updated_at = %s WHERE id = %s", (note, now_str(), row["id"]))
    log("Requested Quotation Revision", "Quotations", f"Requested a revision for QT-{row['quotation_no']}.")
    return jsonify(ok=True)


@bp.delete("/quotations/<qid>")
@require("saved")
def delete(qid):
    db = get_db()
    row = _existing(db, qid)
    payload = {"quotation": row, "items": db.all("SELECT * FROM quotation_items WHERE quotation_id = %s ORDER BY line_no", (row["id"],))}
    archive.add("quotation", row["id"], f"QT-{row['quotation_no']}", f"{row['company']} · ₱{num(row['total']):,.2f}", payload)
    db.run("DELETE FROM quotations WHERE id = %s", (row["id"],))   # items go with it (ON DELETE CASCADE)
    log("Deleted Saved Quotation", "Quotations", f"Moved QT-{row['quotation_no']} to the Archive.")
    return jsonify(ok=True)


def restore(db, p):
    q, items = p["quotation"], p["items"]
    if db.one("SELECT id FROM quotations WHERE quotation_no = %s", (q["quotation_no"],)):
        raise IntegrityError("number in use")
    cols = ["id", "quotation_no", "client_id", "client", "company", "contact", "address", "mobile", "designation", "payment",
            "wholesale", "total", "status", "quote_date", "valid_until", "saved_at", "updated_at", "created_by",
            "created_by_id", "revision_request"]
    if db.one("SELECT id FROM quotations WHERE id = %s", (q["id"],)):
        cols.remove("id")
    new_id = db.run(f"INSERT INTO quotations ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))})", [q[c] for c in cols])
    for it in items:
        db.run("INSERT INTO quotation_items (quotation_id, line_no, item_id, name, brand, uom, description, qty, unit_price, amount) "
               "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
               (new_id, it["line_no"], it["item_id"], it["name"], it["brand"], it["uom"], it["description"], it["qty"],
                it["unit_price"], it["amount"]))


# ---------------------------------------------------------------- presets (saved item selections)

def _preset(r):
    return {"id": str(r["id"]), "name": r["name"], "items": json.loads(r["items"])}


@bp.get("/presets")
@require("quotation")
def list_presets():
    return jsonify(presets=[_preset(r) for r in get_db().all("SELECT * FROM presets ORDER BY id")])


def _preset_items(data):
    raw = data.get("items")
    if not isinstance(raw, list) or not raw:
        fail("A preset must contain at least one item.")
    return json.dumps([{"itemId": str(i.get("itemId")), "qty": to_int(i.get("qty"), "Preset quantity", 1, 1_000_000)}
                       for i in raw if isinstance(i, dict)])


@bp.post("/presets")
@require("quotation")
def create_preset():
    db, data = get_db(), body()
    name = s(data, "name", 80, True, "a preset name")
    new_id = db.run("INSERT INTO presets (name, items, created_by, created_at) VALUES (%s, %s, %s, %s)",
                    (name, _preset_items(data), actor_name(), now_str()))
    log("Saved Preset", "Quotations", f"Saved the preset “{name}”.")
    return jsonify(preset=_preset(db.one("SELECT * FROM presets WHERE id = %s", (new_id,)))), 201


@bp.put("/presets/<pid>")
@require("quotation")
def update_preset(pid):
    db, data, pid = get_db(), body(), valid_id(pid)
    if not db.one("SELECT id FROM presets WHERE id = %s", (pid,)):
        fail("That preset no longer exists.", 404)
    name = s(data, "name", 80, True, "a preset name")
    db.run("UPDATE presets SET name = %s, items = %s WHERE id = %s", (name, _preset_items(data), pid))
    log("Edited Preset", "Quotations", f"Updated the preset “{name}”.")
    return jsonify(preset=_preset(db.one("SELECT * FROM presets WHERE id = %s", (pid,))))


@bp.delete("/presets/<pid>")
@require("quotation")
def delete_preset(pid):
    db, pid = get_db(), valid_id(pid)
    row = db.one("SELECT * FROM presets WHERE id = %s", (pid,))
    if not row:
        fail("That preset no longer exists.", 404)
    archive.add("preset", pid, row["name"], f"{len(json.loads(row['items']))} products", row)
    db.run("DELETE FROM presets WHERE id = %s", (pid,))
    log("Deleted Preset", "Quotations", f"Moved the preset “{row['name']}” to the Archive.")
    return jsonify(ok=True)


def restore_preset(db, p):
    cols = ["id", "name", "items", "created_by", "created_at"]
    if db.one("SELECT id FROM presets WHERE id = %s", (p["id"],)):
        cols.remove("id")
    db.run(f"INSERT INTO presets ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))})", [p[c] for c in cols])
