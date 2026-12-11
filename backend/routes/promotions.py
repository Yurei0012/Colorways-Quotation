"""Promotion and bundle management with backend eligibility and discount calculation."""
import json
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from flask import Blueprint, jsonify

from db import get_db, iso, now_str, num
from security import actor_name, body, current_user, fail, log, require, s, to_money, valid_id

bp = Blueprint("promotions", __name__, url_prefix="/api")
KINDS = ("bundle", "discount")
DISCOUNT_TYPES = ("percentage", "fixed")
TRIGGER_TYPES = ("manual", "item", "category", "minimum", "date")
MAX_PERCENTAGE = Decimal("80")
MAX_APPLICATIONS = 3


def _parse_trigger(value):
    try:
        parsed = json.loads(value or "[]")
    except (TypeError, ValueError):
        return []
    return parsed if isinstance(parsed, list) else []


def _serialize(row, items=()):
    trigger = row["trigger_value"]
    if row["trigger_type"] in ("item", "category"):
        trigger = _parse_trigger(trigger)
    elif row["trigger_type"] == "minimum":
        trigger = num(trigger)
    else:
        trigger = ""
    return {
        "id": str(row["id"]),
        "name": row["name"],
        "kind": row["kind"],
        "discountType": row["discount_type"],
        "discountValue": num(row["discount_value"]),
        "triggerType": row["trigger_type"],
        "triggerValue": trigger,
        "startDate": str(row["start_date"]) if row["start_date"] else "",
        "endDate": str(row["end_date"]) if row["end_date"] else "",
        "active": bool(row["active"]),
        "stackable": bool(row["stackable"]),
        "isTemplate": bool(row["is_template"]),
        "items": [
            {"itemId": str(item["item_id"]), "quantity": int(item["quantity"])}
            for item in items
        ],
        "createdAt": iso(row["created_at"]),
        "updatedAt": iso(row["updated_at"]),
    }


def _items(db, promotion_id):
    return db.all(
        "SELECT item_id, quantity FROM promotion_items WHERE promotion_id = %s ORDER BY id",
        (promotion_id,),
    )


def _clean(data):
    name = " ".join(s(data, "name", 120, True, "the promotion name").split())
    kind = s(data, "kind")
    discount_type = s(data, "discountType")
    trigger_type = s(data, "triggerType") or "manual"
    if kind not in KINDS:
        fail("Choose bundle or discount.")
    if discount_type not in DISCOUNT_TYPES:
        fail("Choose percentage or fixed.")
    if trigger_type not in TRIGGER_TYPES:
        fail("Choose a valid promotion trigger.")
    value = to_money(data.get("discountValue"), "Discount value")
    if value < 0:
        fail("Discount value cannot be negative.")
    if discount_type == "percentage" and value > MAX_PERCENTAGE:
        fail("Percentage discounts cannot exceed 80%.")
    if kind == "bundle" and (not isinstance(data.get("items"), list) or not data.get("items")):
        fail("A bundle requires at least one item.")
    trigger_value = data.get("triggerValue")
    if trigger_type in ("item", "category"):
        if not isinstance(trigger_value, list) or not trigger_value:
            fail("Choose at least one trigger value.")
        trigger_value = json.dumps([str(value).strip() for value in trigger_value if str(value).strip()])
    elif trigger_type == "minimum":
        trigger_value = str(to_money(trigger_value, "Minimum quotation total"))
    else:
        trigger_value = ""
    start = s(data, "startDate")
    end = s(data, "endDate")
    if start and end and start > end:
        fail("The promotion start date cannot be after its end date.")
    return {
        "name": name,
        "kind": kind,
        "discount_type": discount_type,
        "discount_value": value,
        "trigger_type": trigger_type,
        "trigger_value": trigger_value,
        "start_date": start or None,
        "end_date": end or None,
        "active": bool(data.get("active", True)),
        "stackable": bool(data.get("stackable")),
        "is_template": bool(data.get("isTemplate")),
    }


def _save_items(db, promotion_id, raw_items):
    db.run("DELETE FROM promotion_items WHERE promotion_id = %s", (promotion_id,))
    seen = set()
    for raw in raw_items:
        if not isinstance(raw, dict):
            fail("A bundle item is invalid.")
        item_id = valid_id(raw.get("itemId"))
        quantity = int(raw.get("quantity", 1))
        if quantity < 1 or quantity > 1_000_000:
            fail("Bundle quantities must be between 1 and 1,000,000.")
        if item_id in seen:
            fail("A bundle cannot contain the same item twice.")
        seen.add(item_id)
        if not db.one("SELECT id FROM inventory_items WHERE id = %s", (item_id,)):
            fail("A bundle item no longer exists.", 404)
        db.run(
            "INSERT INTO promotion_items (promotion_id, item_id, quantity) VALUES (%s, %s, %s)",
            (promotion_id, item_id, quantity),
        )


@bp.get("/promotions")
@require("quotation")
def list_promotions():
    db = get_db()
    admin = current_user()["role"] == "admin"
    rows = db.all(
        "SELECT * FROM promotions WHERE active = 1 OR is_template = 1 OR %s = 1 ORDER BY name",
        (1 if admin else 0,),
    )
    return jsonify(promotions=[
        _serialize(row, _items(db, row["id"])) for row in rows
    ])


@bp.post("/promotions")
@require(admin=True)
def create():
    db, data = get_db(), body()
    values = _clean(data)
    stamp = now_str()
    promotion_id = db.run(
        "INSERT INTO promotions (name, kind, discount_type, discount_value, trigger_type, trigger_value, "
        "start_date, end_date, active, stackable, is_template, created_by_id, created_at, updated_at) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
        (values["name"], values["kind"], values["discount_type"], str(values["discount_value"]),
         values["trigger_type"], values["trigger_value"], values["start_date"], values["end_date"],
         int(values["active"]), int(values["stackable"]), int(values["is_template"]),
         current_user()["id"], stamp, stamp),
    )
    if values["kind"] == "bundle":
        _save_items(db, promotion_id, data.get("items"))
    log("Created Promotion", "Sales", f"Created {values['name']} ({values['kind']}).",
        affected_type="promotion", affected_id=promotion_id, updated=values)
    return jsonify(promotion=_serialize(db.one("SELECT * FROM promotions WHERE id = %s", (promotion_id,)),
                                        _items(db, promotion_id))), 201


@bp.put("/promotions/<promotion_id>")
@require(admin=True)
def update(promotion_id):
    db, data, pid = get_db(), body(), valid_id(promotion_id)
    row = db.one("SELECT * FROM promotions WHERE id = %s", (pid,))
    if not row:
        fail("That promotion no longer exists.", 404)
    values = _clean(data)
    db.run(
        "UPDATE promotions SET name=%s, kind=%s, discount_type=%s, discount_value=%s, trigger_type=%s, "
        "trigger_value=%s, start_date=%s, end_date=%s, active=%s, stackable=%s, is_template=%s, updated_at=%s "
        "WHERE id=%s",
        (values["name"], values["kind"], values["discount_type"], str(values["discount_value"]),
         values["trigger_type"], values["trigger_value"], values["start_date"], values["end_date"],
         int(values["active"]), int(values["stackable"]), int(values["is_template"]), now_str(), pid),
    )
    if values["kind"] == "bundle":
        _save_items(db, pid, data.get("items"))
    else:
        db.run("DELETE FROM promotion_items WHERE promotion_id = %s", (pid,))
    log("Updated Promotion", "Sales", f"Updated {values['name']}.",
        affected_type="promotion", affected_id=pid, previous=dict(row), updated=values)
    return jsonify(promotion=_serialize(db.one("SELECT * FROM promotions WHERE id = %s", (pid,)),
                                        _items(db, pid)))


@bp.post("/promotions/<promotion_id>/duplicate")
@require(admin=True)
def duplicate(promotion_id):
    db, pid = get_db(), valid_id(promotion_id)
    row = db.one("SELECT * FROM promotions WHERE id = %s", (pid,))
    if not row:
        fail("That promotion no longer exists.", 404)
    stamp = now_str()
    new_id = db.run(
        "INSERT INTO promotions (name, kind, discount_type, discount_value, trigger_type, trigger_value, "
        "start_date, end_date, active, stackable, is_template, created_by_id, created_at, updated_at) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
        (f"{row['name']} Copy", row["kind"], row["discount_type"], row["discount_value"],
         row["trigger_type"], row["trigger_value"], row["start_date"], row["end_date"],
         row["active"], row["stackable"], row["is_template"], current_user()["id"], stamp, stamp),
    )
    for item in _items(db, pid):
        db.run("INSERT INTO promotion_items (promotion_id, item_id, quantity) VALUES (%s, %s, %s)",
               (new_id, item["item_id"], item["quantity"]))
    log("Duplicated Promotion", "Sales", f"Duplicated {row['name']}.",
        affected_type="promotion", affected_id=new_id, updated={"sourceId": pid})
    return jsonify(promotion=_serialize(db.one("SELECT * FROM promotions WHERE id = %s", (new_id,)),
                                        _items(db, new_id))), 201


@bp.delete("/promotions/<promotion_id>")
@require(admin=True)
def delete(promotion_id):
    db, pid = get_db(), valid_id(promotion_id)
    row = db.one("SELECT * FROM promotions WHERE id = %s", (pid,))
    if not row:
        fail("That promotion no longer exists.", 404)
    db.run("DELETE FROM promotions WHERE id = %s", (pid,))
    log("Deleted Promotion", "Sales", f"Deleted {row['name']}.",
        affected_type="promotion", affected_id=pid,
        previous=dict(row), outcome="success")
    return jsonify(ok=True)


def _eligible(promotion, lines, subtotal):
    trigger = promotion["trigger_type"]
    today = datetime.now(timezone.utc).date()
    if trigger == "manual":
        return True
    if trigger == "minimum":
        return subtotal >= Decimal(str(promotion["trigger_value"] or 0))
    if trigger == "date":
        start = promotion["start_date"]
        end = promotion["end_date"]
        return (not start or today >= datetime.strptime(str(start)[:10], "%Y-%m-%d").date()) and \
            (not end or today <= datetime.strptime(str(end)[:10], "%Y-%m-%d").date())
    values = set(_parse_trigger(promotion["trigger_value"]))
    if trigger == "item":
        return any(str(line["item_id"]) in values for line in lines if line["item_id"] is not None)
    if trigger == "category":
        return any(str(line["category"]).strip().casefold() in
                   {str(value).strip().casefold() for value in values} for line in lines)
    return False


def calculate(db, promotion_ids, lines, subtotal, allow_multiple=False):
    ids = [valid_id(value) for value in promotion_ids] if isinstance(promotion_ids, list) else []
    ids = list(dict.fromkeys(ids))
    if not ids:
        return {"subtotal": float(subtotal), "discount": 0.0, "total": float(subtotal), "applications": []}
    if len(ids) > 1 and not allow_multiple:
        fail("Only one promotion can be applied to this quotation.", 409)
    if len(ids) > MAX_APPLICATIONS:
        fail("At most three promotions can be applied.", 409)

    applications = []
    remaining = subtotal
    total_discount = Decimal(0)
    for pid in ids:
        row = db.one("SELECT * FROM promotions WHERE id = %s AND active = 1", (pid,))
        if not row:
            fail("A selected promotion is no longer active.", 404)
        if len(ids) > 1 and not row["stackable"]:
            fail("One of the selected promotions cannot be stacked.", 409)
        if not _eligible(row, lines, subtotal):
            fail(f"{row['name']} is not eligible for this quotation.", 409)

        matched = []
        if row["kind"] == "bundle":
            required = _items(db, pid)
            quantities = {}
            for line in lines:
                if line["item_id"] is not None:
                    quantities[int(line["item_id"])] = quantities.get(int(line["item_id"]), 0) + int(line["qty"])
            if any(quantities.get(int(item["item_id"]), 0) < int(item["quantity"]) for item in required):
                fail(f"{row['name']} requires a complete bundle.", 409)
            matched = [line for line in lines if line["item_id"] is not None and
                       any(int(line["item_id"]) == int(item["item_id"]) for item in required)]
        elif row["trigger_type"] == "item":
            values = set(_parse_trigger(row["trigger_value"]))
            matched = [line for line in lines if str(line["item_id"]) in values]
        elif row["trigger_type"] == "category":
            values = {str(value).strip().casefold() for value in _parse_trigger(row["trigger_value"])}
            matched = [line for line in lines if str(line["category"]).strip().casefold() in values]
        else:
            matched = lines

        basis = sum((line["amount"] for line in matched), Decimal(0))
        if row["discount_type"] == "percentage":
            discount = (basis * Decimal(str(row["discount_value"])) / Decimal(100)).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP)
        else:
            discount = min(Decimal(str(row["discount_value"])), basis)
        discount = min(discount, remaining)
        total_discount += discount
        remaining -= discount
        applications.append({
            "promotionId": str(pid),
            "name": row["name"],
            "kind": row["kind"],
            "discountType": row["discount_type"],
            "discountValue": num(row["discount_value"]),
            "discount": float(discount),
        })
        if total_discount > subtotal * Decimal("0.80"):
            fail("The combined discount cannot exceed 80% of the quotation subtotal.", 409)

    return {
        "subtotal": float(subtotal),
        "discount": float(total_discount),
        "total": float(subtotal - total_discount),
        "applications": applications,
    }


@bp.post("/promotions/preview")
@require("quotation")
def preview():
    from routes.quotations import _lines

    db, data = get_db(), body()
    lines = _lines(db, data)
    for line in lines:
        if line["item_id"] is not None:
            item = db.one("SELECT category FROM inventory_items WHERE id = %s", (line["item_id"],))
            line["category"] = item["category"] if item else ""
        else:
            line["category"] = ""
    subtotal = sum((line["amount"] for line in lines), Decimal(0))
    result = calculate(db, data.get("promotionIds"), lines, subtotal,
                       allow_multiple=current_user()["role"] == "admin")
    return jsonify(result)
