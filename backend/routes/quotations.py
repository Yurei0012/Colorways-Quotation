import json
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from html import escape as escape_html

from flask import Blueprint, Response, current_app, jsonify

from db import IntegrityError, get_db, insert_row, iso, now_str, num
from pdfgen import build_pdf
from routes import archive
from security import (EMAIL_RE, STATUSES, MailError, actor_name, begin_idempotency, body, current_user, fail, has_access,
                      log, notify, require, s, send_mail, to_int, to_money, valid_id)

bp = Blueprint("quotations", __name__, url_prefix="/api")


def long_date(value):
    d = datetime.strptime(str(value)[:10], "%Y-%m-%d")
    return f"{d:%B} {d.day}, {d.year}"


def serialize(r, items):
    try:
        promotions = json.loads(r["promotion_snapshot"] or "[]")
    except (TypeError, ValueError):
        promotions = []
    return {
        "id": str(r["id"]), "quotationNo": r["quotation_no"], "clientId": str(r["client_id"]) if r["client_id"] else "",
        "client": r["client"], "company": r["company"], "contact": r["contact"], "address": r["address"] or "—",
        "mobile": r["mobile"], "designation": r["designation"], "payment": r["payment"], "wholesale": bool(r["wholesale"]),
        "total": num(r["total"]), "subtotal": num(r["subtotal"]), "discountTotal": num(r["discount_total"]),
        "promotions": promotions, "status": r["status"], "version": int(r["version"]),
        "date": long_date(r["quote_date"]),
        "validUntil": long_date(r["valid_until"]), "savedDate": iso(r["saved_at"]), "createdAt": iso(r["saved_at"]),
        "createdBy": r["created_by"], "createdById": str(r["created_by_id"] or ""), "revisionRequest": r["revision_request"] or "",
        "approval": r["approval_status"], "approvalBy": r["approval_by"], "approvalAt": iso(r["approval_at"]),
        "sentTo": r["sent_to"], "sentAt": iso(r["sent_at"]),
        "items": [{"itemId": str(i["item_id"]) if i["item_id"] else "", "sku": i["sku"] or "", "name": i["name"], "brand": i["brand"], "uom": i["uom"],
                   "description": i["description"], "qty": int(i["qty"]), "unitPrice": num(i["unit_price"]),
                   "amount": num(i["amount"])} for i in items],
    }


def load_all(db, where="", params=()):
    rows = db.all(f"SELECT * FROM quotations {where} ORDER BY id DESC", params)
    by_q = {}
    for it in db.all("SELECT * FROM quotation_items ORDER BY quotation_id, line_no, id"):
        by_q.setdefault(it["quotation_id"], []).append(it)
    return [serialize(r, by_q.get(r["id"], [])) for r in rows]


def items_text(items):
    """The proposal as readable lines for the activity log and e-mails."""
    return "\n".join(
        f"• {i['qty']} {i['uom'] or 'pc'} × {i['name']}"
        f"{' [' + i['sku'] + ']' if i.get('sku') else ''} @ ₱{i['unitPrice']:,.2f} = ₱{i['amount']:,.2f}"
        for i in items
    ) or "• (no items)"


def summary(q):
    return (f"QT-{q['quotationNo']} · {q['company']} (contact: {q['client']})\nDate: {q['date']} · Wholesale: "
            f"{'yes' if q['wholesale'] else 'no'} · Status: {q['status']}\nProposed items:\n{items_text(q['items'])}\nTotal: ₱{q['total']:,.2f}")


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


def _lines(db, data, previous=None, allow_out_of_stock_ids=()):
    raw = data.get("items")
    if not isinstance(raw, list) or not raw:
        fail("Add at least one item before saving the quotation.")
    wholesale = bool(data.get("wholesale"))
    previous = previous or {}
    allowed_out_of_stock = {str(item_id) for item_id in allow_out_of_stock_ids}
    out = []
    for n, line in enumerate(raw[:500]):
        if not isinstance(line, dict):
            fail("An item in the quotation is invalid.")
        qty = to_int(line.get("qty"), "Quantity", 1, 1_000_000)
        sent = to_money(line.get("unitPrice"), "Unit price")
        item_id = str(line.get("itemId") or "")
        prior = previous.get(item_id, {})
        stock = db.one("SELECT * FROM inventory_items WHERE id = %s", (line.get("itemId"),)) if item_id.isdigit() else None
        if stock and int(stock["stock"]) <= 0 and str(stock["id"]) not in allowed_out_of_stock:
            fail(f"{stock['name']} is out of stock and cannot be quoted.", 409)
        price = sent
        if stock:
            live = Decimal(str(stock["wholesale_price"] if wholesale else stock["retail_price"]))
            # Keep an old saved price while editing; otherwise the inventory price is the truth.
            price = sent if prior.get("price") == sent else live
        out.append({"item_id": stock["id"] if stock else (int(item_id) if prior else None),
                    "sku": prior.get("sku") or (stock["sku"] if stock else s(line, "sku", 60)),
                    "name": s(line, "name", 200, False) or (stock["name"] if stock else "Item"),
                    "brand": s(line, "brand", 120), "uom": s(line, "uom", 30), "description": s(line, "description", 255),
                    "qty": qty, "price": price, "amount": price * qty, "line_no": n,
                    "category": stock["category"] if stock else ""})
    return out


def _save_items(db, qid, lines):
    db.run("DELETE FROM quotation_items WHERE quotation_id = %s", (qid,))
    for ln in lines:
        db.run("INSERT INTO quotation_items (quotation_id, line_no, item_id, sku, name, brand, uom, description, qty, unit_price, amount) "
               "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
               (qid, ln["line_no"], ln["item_id"], ln["sku"], ln["name"], ln["brand"], ln["uom"], ln["description"], ln["qty"],
                str(ln["price"]), str(ln["amount"])))


def _header(db, data):
    client = db.one("SELECT * FROM clients WHERE id = %s", (data.get("clientId"),)) if str(data.get("clientId") or "").isdigit() else None
    if not client:
        fail("Select a client before saving the quotation.")
    return client


def _to_view(lines):
    return [{"itemId": str(l["item_id"] or ""), "name": l["name"], "brand": l["brand"], "uom": l["uom"], "description": l["description"],
             "qty": l["qty"], "unitPrice": float(l["price"]), "amount": float(l["amount"])} for l in lines]


def _footer(db):
    from routes.misc import _footer as read_footer
    return read_footer(db)


def _terms(db):
    from routes.misc import _terms as read_terms
    return read_terms(db)


def _pdf_for(db, q):
    client = db.one("SELECT * FROM clients WHERE id = %s", (q["clientId"],)) if q.get("clientId") else None
    extras = {"tinNumber": client["tin_number"], "landline": client["landline"]} if client else {}
    return build_pdf(q, _footer(db), extras, _terms(db))


@bp.post("/quotations")
@require("quotation")
def create():
    db, data = get_db(), body()
    replay = begin_idempotency(db, data)
    if replay:
        return jsonify(replay["body"]), replay["status"]
    client = _header(db, data)
    lines = _lines(db, data)
    subtotal = sum((l["amount"] for l in lines), Decimal(0))
    from routes.promotions import calculate
    promotion_result = calculate(db, data.get("promotionIds"), lines, subtotal,
                                 allow_multiple=current_user()["role"] == "admin")
    total = Decimal(str(promotion_result["total"]))
    today = datetime.now(timezone.utc).date()
    me = current_user()
    for attempt in range(5):
        number = _next_number(db)
        try:
            qid = db.run(
                "INSERT INTO quotations (quotation_no, client_id, client, company, contact, address, mobile, designation, payment, "
                "wholesale, total, subtotal, discount_total, promotion_snapshot, status, quote_date, valid_until, "
                "saved_at, updated_at, created_by, created_by_id) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                (number, client["id"], client["name"], client["company"],
                 " · ".join(x for x in (client["name"], client["designation"]) if x), client["address"], client["mobile"],
                 client["designation"], client["payment_terms"] or "As agreed", int(bool(data.get("wholesale"))), str(total),
                 str(subtotal), str(promotion_result["discount"]), json.dumps(promotion_result["applications"]),
                 "Pending", str(today), str(today + timedelta(days=30)), now_str(), now_str(), actor_name(me), me["id"]))
            break
        except IntegrityError:
            if attempt == 4:
                raise
    _save_items(db, qid, lines)
    q = load_all(db, "WHERE id = %s", (qid,))[0]
    log("Quotation Created", "Quotations", f"Created by {actor_name(me)} on {q['date']}.\n" + summary(q),
        affected_type="quotation", affected_id=qid, updated=q)
    notify("quotation", f"New quotation QT-{number}", f"{actor_name(me)} made a quotation for {client['company']} · ₱{q['total']:,.2f}.",
           "savedquotations.php", target_type="quotation", target_id=qid)
    return jsonify(quotation=q), 201


@bp.put("/quotations/<qid>")
@require("quotation")
def update(qid):
    db, data, qid = get_db(), body(), valid_id(qid)
    row = db.one("SELECT * FROM quotations WHERE id = %s", (qid,))
    if not row:
        fail("This saved quotation no longer exists.", 404)
    before = load_all(db, "WHERE id = %s", (qid,))[0]
    expected_version = data.get("version")
    if expected_version is not None:
        if type(expected_version) is not int or expected_version < 0:
            fail("The quotation version is invalid.", 400)
        if expected_version != int(row["version"]):
            fail("This quotation changed elsewhere. Refresh it and try again.", 409)
    client = _header(db, data)
    prev = {str(i["item_id"]): {"price": Decimal(str(i["unit_price"])), "sku": i["sku"] or ""} for i in
            db.all("SELECT item_id, unit_price, sku FROM quotation_items WHERE quotation_id = %s", (qid,)) if i["item_id"]}
    ordered_item_ids = {
        str(i["item_id"]) for i in db.all(
            "SELECT DISTINCT item_id FROM quotation_items WHERE quotation_id = %s AND item_id IS NOT NULL", (qid,))
    } if row["status"] == "Ordered" else set()
    lines = _lines(db, data, prev, ordered_item_ids)
    subtotal = sum((l["amount"] for l in lines), Decimal(0))
    from routes.promotions import calculate
    promotion_result = calculate(db, data.get("promotionIds"), lines, subtotal,
                                 allow_multiple=current_user()["role"] == "admin")
    total = Decimal(str(promotion_result["total"]))
    if row["status"] == "Ordered":
        if _inventory_quantities(db, qid) != _line_inventory_quantities(lines):
            fail("Change this quotation from Ordered before changing its inventory items or quantities.", 409)
    same = lambda a, b: (a or "").strip() == (b or "").strip()
    contact = row["contact"] if (same(client["name"], row["client"]) and same(client["company"], row["company"])
                                 and same(client["designation"], row["designation"])) else \
        " · ".join(x for x in (client["name"], client["designation"]) if x)
    # Any change means the earlier approval no longer applies.
    params = (client["id"], client["name"], client["company"], contact, client["address"], client["mobile"],
              client["designation"], client["payment_terms"] or "As agreed", int(bool(data.get("wholesale"))),
              str(total), str(subtotal), str(promotion_result["discount"]),
              json.dumps(promotion_result["applications"]), "none", "", None, None, now_str())
    where = "id=%s"
    if expected_version is not None:
        where += " AND version=%s"
        params += (qid, expected_version)
    else:
        params += (qid,)
    changed = db.run(
        "UPDATE quotations SET client_id=%s, client=%s, company=%s, contact=%s, address=%s, mobile=%s, designation=%s, "
        "payment=%s, wholesale=%s, total=%s, subtotal=%s, discount_total=%s, promotion_snapshot=%s, "
        "approval_status=%s, approval_by=%s, approval_at=%s, "
        "approval_requested_by_id=%s, updated_at=%s, version=version + 1 "
        f"WHERE {where}",
        params,
    )
    if changed != 1:
        fail("This quotation changed elsewhere. Refresh it and try again.", 409)
    _save_items(db, qid, lines)
    q = load_all(db, "WHERE id = %s", (qid,))[0]
    log("Quotation Updated", "Quotations",
        f"Edited by {actor_name()}.\nBEFORE: ₱{before['total']:,.2f}\n{items_text(before['items'])}\nAFTER:\n" + summary(q)
        + ("\nThe earlier approval was cleared." if before["approval"] != "none" else ""),
        affected_type="quotation", affected_id=qid,
        previous={"total": before["total"], "items": before["items"]},
        updated={"total": q["total"], "items": q["items"]})
    notify("quotation", f"Quotation QT-{q['quotationNo']} edited", f"{actor_name()} edited it. New total ₱{q['total']:,.2f}.",
           "savedquotations.php", target_type="quotation", target_id=qid)
    return jsonify(quotation=q)


def _existing(db, qid):
    row = db.one("SELECT * FROM quotations WHERE id = %s", (valid_id(qid),))
    if not row:
        fail("That quotation no longer exists.", 404)
    return row


def _inventory_quantities(db, qid):
    rows = db.all(
        "SELECT item_id, SUM(qty) AS qty FROM quotation_items "
        "WHERE quotation_id = %s AND item_id IS NOT NULL GROUP BY item_id",
        (qid,),
    )
    return {int(row["item_id"]): int(row["qty"]) for row in rows}


def _line_inventory_quantities(lines):
    quantities = {}
    for line in lines:
        if line["item_id"] is not None:
            item_id = int(line["item_id"])
            quantities[item_id] = quantities.get(item_id, 0) + line["qty"]
    return quantities


def _change_status(db, row, status):
    previous = row["status"]
    if previous == status:
        return
    changed = db.run(
        "UPDATE quotations SET status = %s, updated_at = %s, version = version + 1 "
        "WHERE id = %s AND status = %s",
        (status, now_str(), row["id"], previous),
    )
    if not changed:
        fail("This quotation's status changed. Refresh and try again.", 409)
    if previous == "Ordered" or status == "Ordered":
        direction = -1 if status == "Ordered" else 1
        for item_id, quantity in sorted(_inventory_quantities(db, row["id"]).items()):
            item = db.one("SELECT name, stock FROM inventory_items WHERE id = %s", (item_id,))
            if not item:
                fail("An inventory item in this quotation no longer exists.", 409)
            if direction < 0:
                changed = db.run(
                    "UPDATE inventory_items SET stock = stock - %s, updated_at = %s "
                    "WHERE id = %s AND stock >= %s",
                    (quantity, now_str(), item_id, quantity),
                )
                if not changed:
                    current = db.one("SELECT stock FROM inventory_items WHERE id = %s", (item_id,))
                    available = int(current["stock"]) if current else 0
                    fail(
                        f"Not enough stock for {item['name']}. Required: {quantity}; available: {available}.",
                        409,
                    )
            else:
                db.run(
                    "UPDATE inventory_items SET stock = stock + %s, updated_at = %s WHERE id = %s",
                    (quantity, now_str(), item_id),
                )


@bp.patch("/quotations/<qid>/status")
@require(admin=True)
def set_status(qid):
    db = get_db()
    data = body()
    row, status = _existing(db, qid), s(data, "status")
    if status not in STATUSES:
        fail("Choose a valid status.")
    if row["status"] == "Ordered" and status != "Ordered" and data.get("confirmed") is not True:
        fail("Confirm the status change before changing this ordered quotation.", 409)
    _change_status(db, row, status)
    log("Updated Quotation Status", "Quotations",
        f"QT-{row['quotation_no']} ({row['company']}): {row['status']} → {status}.",
        affected_type="quotation", affected_id=row["id"],
        previous={"status": row["status"]}, updated={"status": status})
    notify("quotation", f"QT-{row['quotation_no']} status updated", f"{actor_name()} changed its status to {status}.",
           "savedquotations.php", target_type="quotation", target_id=row["id"])
    return jsonify(ok=True, status=status)


# ---------------------------------------------------------------- approval + e-mail

@bp.post("/quotations/<qid>/request-approval")
@require("saved", "quotation")
def request_approval(qid):
    db, me = get_db(), current_user()
    row = _existing(db, qid)
    if row["approval_status"] == "requested":
        fail("Approval was already requested. Please wait for the administrator.", 409)
    if row["approval_status"] == "approved":
        fail("This quotation is already approved.", 409)
    db.run("UPDATE quotations SET approval_status = %s, approval_by = %s, approval_at = %s, "
           "approval_requested_by_id = %s WHERE id = %s",
           ("requested", "", None, me["id"], row["id"]))
    q = load_all(db, "WHERE id = %s", (row["id"],))[0]
    log("Requested Approval", "Quotations", f"{actor_name()} asked for approval to send.\n" + summary(q))
    notify("approval", f"Approval requested for QT-{row['quotation_no']}",
           f"{actor_name()} wants to send it to {row['company']} (₱{q['total']:,.2f}).", "savedquotations.php",
           target_type="quotation", target_id=row["id"])
    return jsonify(quotation=q)


@bp.post("/quotations/<qid>/approval")
@require(admin=True)
def decide(qid):
    db, data = get_db(), body()
    row = _existing(db, qid)
    decision, note = s(data, "decision"), s(data, "note", 300)
    if decision not in ("approve", "reject"):
        fail("Choose approve or reject.")
    if row["approval_status"] != "requested":
        fail("There is no pending approval request for this quotation.", 409)
    new = "approved" if decision == "approve" else "rejected"
    db.run("UPDATE quotations SET approval_status = %s, approval_by = %s, approval_at = %s WHERE id = %s",
           (new, actor_name(), now_str(), row["id"]))
    q = load_all(db, "WHERE id = %s", (row["id"],))[0]
    log("Approved Quotation" if new == "approved" else "Rejected Quotation", "Quotations",
        f"{actor_name()} {new} sending QT-{row['quotation_no']} (requested by {row['created_by']}).\n" + (f"Note: {note}\n" if note else "") + summary(q))
    requester_id = row["approval_requested_by_id"]
    if requester_id is not None:
        notify("approval", f"QT-{row['quotation_no']} {new}",
               f"Your request was {new} by {actor_name()}." + (f" Note: {note}" if note else ""),
               "savedquotations.php", user_id=requester_id,
               target_type="quotation", target_id=row["id"])
    return jsonify(quotation=q)


@bp.post("/quotations/<qid>/send")
@require("saved")
def send(qid):
    db, data, me = get_db(), body(), current_user()
    row = _existing(db, qid)
    if me["role"] != "admin" and row["approval_status"] != "approved":
        fail("This quotation must be approved by the administrator before it can be e-mailed.", 403)
    to = s(data, "to", 190, True, "the recipient's email")
    if not EMAIL_RE.match(to):
        fail("Enter a valid email address.")
    note = s(data, "message", 1000)
    q = load_all(db, "WHERE id = %s", (row["id"],))[0]
    pdf = _pdf_for(db, q)
    subject = f"Quotation QT-{q['quotationNo']} from Colorways Office and School Supplies"
    greeting = f"Dear {q['client']},"
    text = (f"{greeting}\n\n{note + chr(10) + chr(10) if note else ''}Please find attached our quotation QT-{q['quotationNo']} dated {q['date']} "
            f"for {len(q['items'])} item(s), total ₱{q['total']:,.2f}. It is valid until {q['validUntil']}.\n\nThank you,\n"
            "Colorways Office and School Supplies\n(046) 4873741 / 09660042202")
    html = _quotation_email_html(q, note)
    try:
        send_mail(to, subject, text, html, [(f"Quotation-QT-{q['quotationNo']}.pdf", pdf, "application/pdf")])
    except MailError as exc:
        fail(str(exc), 502)
    _change_status(db, row, "Sent")
    db.run("UPDATE quotations SET sent_to = %s, sent_at = %s, updated_at = %s WHERE id = %s",
           (to, now_str(), now_str(), row["id"]))
    log("Quotation Emailed", "Quotations",
        f"{actor_name()} e-mailed QT-{q['quotationNo']} to {to}.\nSent to: {q['client']} ({q['company']}) <{to}>\nSubject: {subject}\n"
        + (f"Message: {note}\n" if note else "") + f"Attachment: Quotation-QT-{q['quotationNo']}.pdf\nProposals sent:\n{items_text(q['items'])}\nTotal: ₱{q['total']:,.2f}"
        + (f"\nApproved by {row['approval_by']}" if me["role"] != "admin" else "\nSent directly by the administrator."))
    if me["role"] != "admin":
        notify("sent", f"QT-{q['quotationNo']} was e-mailed", f"{actor_name()} sent it to {to}.", "savedquotations.php",
               target_type="quotation", target_id=row["id"])
    return jsonify(quotation=load_all(db, "WHERE id = %s", (row["id"],))[0])


def _quotation_email_html(q, note):
    greeting = escape_html(f"Dear {q['client']},")
    safe_note = escape_html(note)
    rows = "".join(f"<tr><td>{escape_html(str(i['qty']))} {escape_html(str(i['uom']))}</td>"
                   f"<td>{escape_html(str(i['name']))}</td><td align='right'>₱{i['unitPrice']:,.2f}</td>"
                   f"<td align='right'>₱{i['amount']:,.2f}</td></tr>" for i in q["items"])
    return (f"<p>{greeting}</p>" + (f"<p>{safe_note}</p>" if note else "") +
            f"<p>Please find attached our quotation <b>QT-{escape_html(str(q['quotationNo']))}</b> "
            f"dated {escape_html(str(q['date']))}. It is valid until {escape_html(str(q['validUntil']))}.</p>"
            f"<table cellpadding='6' style='border-collapse:collapse;border:1px solid #ddd'><tr><th>Qty</th><th>Item</th><th>Unit</th><th>Total</th></tr>{rows}"
            f"<tr><td colspan='3' align='right'><b>Total</b></td><td align='right'><b>₱{q['total']:,.2f}</b></td></tr></table>"
            "<p>Thank you,<br>Colorways Office and School Supplies<br>(046) 4873741 / 09660042202</p>")


def _pdf_response(pdf, number):
    return Response(pdf, mimetype="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="Quotation-QT-{number}.pdf"'})


@bp.get("/quotations/<qid>/pdf")
@require("saved", "quotation")
def download(qid):
    db = get_db()
    row = _existing(db, qid)
    q = load_all(db, "WHERE id = %s", (row["id"],))[0]
    log("Downloaded Quotation", "Quotations", f"{actor_name()} downloaded the PDF of QT-{q['quotationNo']} ({q['company']}).")
    return _pdf_response(_pdf_for(db, q), q["quotationNo"])


@bp.post("/quotations/pdf")
@require("quotation")
def download_draft():
    """PDF of a quotation that hasn't been saved yet (the Download button in the quotation preview)."""
    db, data = get_db(), body()
    client = _header(db, data)
    ordered = db.one("SELECT * FROM quotations WHERE id = %s AND status = %s",
                     (data.get("quotationId"), "Ordered")) if str(data.get("quotationId") or "").isdigit() else None
    ordered_item_ids = set()
    if ordered and int(ordered["client_id"]) == int(client["id"]):
        ordered_item_ids = {
            str(i["item_id"]) for i in db.all(
                "SELECT DISTINCT item_id FROM quotation_items WHERE quotation_id = %s AND item_id IS NOT NULL",
                (ordered["id"],))
        }
    lines = _lines(db, data, allow_out_of_stock_ids=ordered_item_ids)
    if ordered_item_ids and _inventory_quantities(db, ordered["id"]) != _line_inventory_quantities(lines):
        fail("An Ordered quotation's inventory items and quantities cannot be changed.", 409)
    subtotal = sum((line["amount"] for line in lines), Decimal(0))
    from routes.promotions import calculate
    promotion_result = calculate(db, data.get("promotionIds"), lines, subtotal,
                                 allow_multiple=current_user()["role"] == "admin")
    today = datetime.now(timezone.utc).date()
    q = {"quotationNo": ordered["quotation_no"] if ordered_item_ids else
         data.get("quotationNo") if str(data.get("quotationNo") or "").isdigit() else "DRAFT", "client": client["name"],
         "company": client["company"], "address": client["address"], "mobile": client["mobile"], "designation": client["designation"],
         "clientId": str(client["id"]), "date": long_date(today), "validUntil": long_date(today + timedelta(days=30)),
         "total": promotion_result["total"], "items": _to_view(lines),
         "subtotal": promotion_result["subtotal"], "discountTotal": promotion_result["discount"],
         "promotions": promotion_result["applications"]}
    return _pdf_response(_pdf_for(db, q), q["quotationNo"])


@bp.delete("/quotations/<qid>")
@require("saved")
def delete(qid):
    db = get_db()
    row = _existing(db, qid)
    q = load_all(db, "WHERE id = %s", (row["id"],))[0]
    payload = {"quotation": row, "items": db.all("SELECT * FROM quotation_items WHERE quotation_id = %s ORDER BY line_no", (row["id"],))}
    archive_id = archive.add("quotation", row["id"], f"QT-{row['quotation_no']}", f"{row['company']} · ₱{num(row['total']):,.2f}", payload)
    db.run("DELETE FROM quotations WHERE id = %s", (row["id"],))   # items go with it (ON DELETE CASCADE)
    log("Deleted Saved Quotation", "Quotations", f"{actor_name()} moved a quotation to the Archive.\n" + summary(q))
    notify("quotation", f"Quotation QT-{row['quotation_no']} deleted", f"{actor_name()} deleted it (it is in the Archive).", "archive.php",
           target_type="archive", target_id=archive_id)
    return jsonify(ok=True)


def restore(db, p):
    q, items = p["quotation"], p["items"]
    if q.get("status") == "Not Ordered":
        q = {**q, "status": "Pending"}
    if db.one("SELECT id FROM quotations WHERE quotation_no = %s", (q["quotation_no"],)):
        raise IntegrityError("number in use")
    new_id = insert_row(db, "quotations", q, ["id", "quotation_no", "client_id", "client", "company", "contact", "address", "mobile",
                                              "designation", "payment", "wholesale", "total", "status", "quote_date", "valid_until",
                                              "saved_at", "updated_at", "created_by", "created_by_id", "revision_request",
                                              "approval_status", "approval_by", "approval_at", "approval_requested_by_id",
                                              "sent_to", "sent_at"])
    for it in items:
        it = {**it, "quotation_id": new_id, "line_no": it.get("line_no", it.get("position", 0))}
        insert_row(db, "quotation_items", it, ["quotation_id", "line_no", "item_id", "sku", "name", "brand", "uom",
                                               "description", "qty", "unit_price", "amount"])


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
    notify("quotation", f"Preset saved: {name}", f"{actor_name()} saved a quotation preset.", "quotation.php",
           target_type="preset", target_id=new_id)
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
    notify("quotation", f"Preset updated: {name}", f"{actor_name()} updated a quotation preset.", "quotation.php",
           target_type="preset", target_id=pid)
    return jsonify(preset=_preset(db.one("SELECT * FROM presets WHERE id = %s", (pid,))))


@bp.delete("/presets/<pid>")
@require("quotation")
def delete_preset(pid):
    db, pid = get_db(), valid_id(pid)
    row = db.one("SELECT * FROM presets WHERE id = %s", (pid,))
    if not row:
        fail("That preset no longer exists.", 404)
    archive_id = archive.add("preset", pid, row["name"], f"{len(json.loads(row['items']))} products", row)
    db.run("DELETE FROM presets WHERE id = %s", (pid,))
    log("Deleted Preset", "Quotations", f"Moved the preset “{row['name']}” to the Archive.")
    notify("quotation", f"Preset archived: {row['name']}", f"{actor_name()} moved the preset to the Archive.", "archive.php",
           target_type="archive", target_id=archive_id)
    return jsonify(ok=True)


def restore_preset(db, p):
    insert_row(db, "presets", p, ["id", "name", "items", "created_by", "created_at"])