from decimal import Decimal, ROUND_HALF_UP

from flask import Blueprint, jsonify, request

from db import (IntegrityError, allocate_item_code, get_db, insert_row, iso, next_sku as preview_sku,
                now_str, num)
from routes import archive
from security import (actor_name, begin_idempotency, body, current_user, fail, has_access, log, notify, require, s,
                      to_int, to_money, valid_id)

bp = Blueprint("inventory", __name__, url_prefix="/api")

SELECT = ("SELECT i.*, sp.name AS supplier_name FROM inventory_items i "
          "LEFT JOIN suppliers sp ON sp.id = i.supplier_id")


def serialize(r, full):
    item = {
        "id": str(r["id"]), "name": r["name"], "brand": r["brand"], "sku": r["sku"], "category": r["category"],
        "stock": int(r["stock"]), "uom": r["uom"], "version": int(r["version"]),
        "retailPrice": num(r["retail_price"]),
        "wholesalePrice": num(r["wholesale_price"]), "threshold": int(r["threshold"]), "image": r["image"] or "",
    }
    if full:  # supplier costs and markups are only for people who may open Inventory
        item.update({
            "supplier": r["supplier_name"] or "", "supplierPrice": num(r["supplier_price"]),
            "specialPrice": num(r["special_price"]), "retailMarkup": num(r["retail_markup"]),
            "wholesaleMarkup": num(r["wholesale_markup"]), "specialMarkup": num(r["special_markup"]),
            "supplierLink": r["supplier_link"], "notes": r["notes"] or "",
        })
    return item


def _can_full():
    return has_access(current_user(), "inventory")


def supplier_id(db, name):
    row = db.one("SELECT id FROM suppliers WHERE LOWER(name) = %s", (name.lower(),))
    if row:
        return row["id"]
    return db.run("INSERT INTO suppliers (name, created_at) VALUES (%s, %s)", (name, now_str()))


@bp.get("/inventory")
@require("inventory", "quotation")
def list_items():
    rows = get_db().all(SELECT + " ORDER BY i.sort_order, i.id")
    full = _can_full()
    return jsonify(items=[serialize(r, full) for r in rows])


@bp.get("/inventory/next-sku")
@require("inventory")
def preview_next_sku():
    return jsonify(sku=preview_sku(get_db(), request.args.get("category", "")))


@bp.get("/suppliers")
@require("inventory")
def list_suppliers():
    rows = get_db().all("SELECT id, name FROM suppliers ORDER BY id")
    return jsonify(suppliers=[{"id": str(r["id"]), "name": r["name"]} for r in rows])


@bp.get("/inventory/categories")
@require("inventory")
def list_categories():
    rows = get_db().all("SELECT id, name FROM inventory_categories ORDER BY name")
    return jsonify(categories=[{"id": str(r["id"]), "name": r["name"]} for r in rows])


@bp.post("/inventory/categories")
@require("inventory")
def add_category():
    db = get_db()
    name = " ".join(s(body(), "name", 80, True, "the category name").split())
    name_key = name.casefold()
    used = db.all("SELECT DISTINCT category FROM inventory_items")
    if any(name_key == row["category"].strip().casefold() for row in used) or db.one(
        "SELECT id FROM inventory_categories WHERE name_key = %s", (name_key,)
    ):
        fail("A category with this name already exists.", 409)

    try:
        category_id = db.run(
            "INSERT INTO inventory_categories (name, name_key, created_at) VALUES (%s, %s, %s)",
            (name, name_key, now_str()),
        )
    except IntegrityError:
        fail("A category with this name already exists.", 409)
    log("Added Inventory Category", "Inventory", f"Added the category {name}.")
    notify("inventory", f"Category added: {name}", f"{actor_name()} added an inventory category.", "inventory.php",
           target_type="category", target_id=category_id)
    return jsonify(category={"id": str(category_id), "name": name}), 201


@bp.delete("/inventory/categories/<category_id>")
@require("inventory")
def delete_category(category_id):
    db, cid = get_db(), valid_id(category_id)
    row = db.one("SELECT * FROM inventory_categories WHERE id = %s", (cid,))
    if not row:
        fail("That category no longer exists.", 404)
    used = db.one("SELECT COUNT(*) AS n FROM inventory_items WHERE LOWER(TRIM(category)) = %s",
                  (row["name"].lower(),))["n"]
    if used:
        fail(f"{row['name']} is used by {used} inventory item{'s' if used != 1 else ''}.", 409)

    archive_id = archive.add("category", cid, row["name"], "Inventory category", row)
    db.run("DELETE FROM inventory_categories WHERE id = %s", (cid,))
    log("Deleted Inventory Category", "Inventory", f"Moved the category {row['name']} to the Archive.")
    notify("inventory", f"Category archived: {row['name']}", f"{actor_name()} moved an inventory category to the Archive.", "archive.php",
           target_type="archive", target_id=archive_id)
    return jsonify(ok=True)


@bp.post("/suppliers")
@require("inventory")
def add_supplier():
    db = get_db()
    name = " ".join(s(body(), "name", 120, True, "the supplier name").split())
    if db.one("SELECT id FROM suppliers WHERE LOWER(name) = %s", (name.lower(),)):
        fail("A supplier with this name already exists.", 409)
    new_id = db.run("INSERT INTO suppliers (name, created_at) VALUES (%s, %s)", (name, now_str()))
    log("Added Supplier", "Inventory", f"Added the supplier {name}.")
    notify("inventory", f"Supplier added: {name}", f"{actor_name()} added a supplier.", "inventory.php",
           target_type="supplier", target_id=new_id)
    return jsonify(supplier={"id": str(new_id), "name": name}), 201


@bp.delete("/suppliers/<sid>")
@require("inventory")
def delete_supplier(sid):
    db, sid = get_db(), valid_id(sid)
    row = db.one("SELECT * FROM suppliers WHERE id = %s", (sid,))
    if not row:
        fail("That supplier no longer exists.", 404)
    used = db.one("SELECT COUNT(*) AS n FROM inventory_items WHERE supplier_id = %s", (sid,))["n"]
    if used:
        fail(f"{row['name']} still supplies {used} item{'s' if used != 1 else ''}. Move or delete those items first.", 409)
    archive_id = archive.add("supplier", sid, row["name"], "Supplier", row)
    db.run("DELETE FROM suppliers WHERE id = %s", (sid,))
    log("Deleted Supplier", "Inventory", f"Moved the supplier {row['name']} to the Archive.")
    notify("inventory", f"Supplier archived: {row['name']}", f"{actor_name()} moved the supplier to the Archive.", "archive.php",
           target_type="archive", target_id=archive_id)
    return jsonify(ok=True)


def restore_supplier(db, p):
    if db.one("SELECT id FROM suppliers WHERE LOWER(name) = %s", (p["name"].lower(),)):
        raise IntegrityError("supplier exists")
    insert_row(db, "suppliers", p, ["id", "name", "created_at"])


def restore_category(db, p):
    name = p["name"]
    name_key = p.get("name_key") or name.casefold()
    if db.one("SELECT id FROM inventory_categories WHERE name_key = %s", (name_key,)):
        raise IntegrityError("category exists")
    insert_row(db, "inventory_categories", {**p, "name_key": name_key},
               ["id", "name", "name_key", "created_at"])


def _price(supplier_price, markup):
    return (supplier_price * (1 + markup / Decimal(100))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _clean(db, data, exclude_id=None):
    category = s(data, "category", 80) or "Uncategorized"
    existing = db.one("SELECT sku, category FROM inventory_items WHERE id = %s", (exclude_id,)) if exclude_id else None
    if existing and existing["category"].strip().casefold() == category.strip().casefold():
        sku = existing["sku"]
    else:
        sku = allocate_item_code(db, category)
    v = {
        "name": s(data, "name", 160, True, "the item name"), "brand": s(data, "brand", 120),
        "sku": sku,
        "category": category, "uom": s(data, "uom", 30, True, "a unit"),
        "supplier": " ".join(s(data, "supplier", 120).split()),
        "supplier_link": s(data, "supplierLink", 500), "notes": s(data, "notes", 500),
        "stock": to_int(data.get("stock"), "Stock", 0), "threshold": to_int(data.get("threshold", 8), "Low stock threshold", 0),
    }
    if not v["supplier"]:
        fail("Choose a supplier.")
    if v["supplier_link"] and not v["supplier_link"].lower().startswith(("http://", "https://")):
        fail("Enter a valid link beginning with http:// or https://.")
    if db.one("SELECT id FROM inventory_items WHERE LOWER(sku) = %s AND id <> %s", (v["sku"].lower(), exclude_id or 0)):
        fail("Another item already uses this SKU.", 409)
    sp = to_money(data.get("supplierPrice"), "Supplier price")
    v["supplier_price"] = sp
    for key, label in (("retail", "Retail"), ("wholesale", "Wholesale"), ("special", "Special")):
        markup = to_money(data.get(f"{key}Markup"), f"{label} markup", 10000)
        price = _price(sp, markup)
        if data.get(f"{key}PriceManual"):  # a selling price typed in by hand wins over the markup calculation
            price = to_money(data.get(f"{key}Price"), f"{label} price")
        v[f"{key}_markup"], v[f"{key}_price"] = markup, price
    image = data.get("image")
    v["image"] = image if isinstance(image, str) and len(image) < 2_000_000 else ""
    return v


COLS = ["name", "brand", "sku", "category", "uom", "supplier_link", "notes", "stock", "threshold", "supplier_price",
        "retail_markup", "wholesale_markup", "special_markup", "retail_price", "wholesale_price", "special_price", "image"]


def _vals(v):
    return [str(v[c]) if isinstance(v[c], Decimal) else v[c] for c in COLS]


@bp.post("/inventory")
@require("inventory")
def create():
    db, data = get_db(), body()
    replay = begin_idempotency(db, data)
    if replay:
        return jsonify(replay["body"]), replay["status"]
    v = _clean(db, data)
    top = db.one("SELECT MAX(sort_order) AS m FROM inventory_items")
    stamp = now_str()
    new_id = db.run(
        f"INSERT INTO inventory_items ({', '.join(COLS)}, supplier_id, sort_order, created_at, updated_at) "
        f"VALUES ({', '.join(['%s'] * len(COLS))}, %s, %s, %s, %s)",
        _vals(v) + [supplier_id(db, v["supplier"]), (top["m"] or 0) + 1, stamp, stamp])
    log("Added Item Inventory", "Inventory", f"Added {v['name']} ({v['sku']}).\nBrand: {v['brand'] or '—'} · Category: {v['category']}\n"
        f"Supplier: {v['supplier']} · Cost: ₱{v['supplier_price']}\nRetail ₱{v['retail_price']} · Wholesale ₱{v['wholesale_price']} · "
        f"Special ₱{v['special_price']}\nStock: {v['stock']} {v['uom']}",
        affected_type="inventory", affected_id=new_id, updated=v)
    notify("inventory", f"Inventory item added: {v['name']}", f"{actor_name()} added SKU {v['sku']}.", "inventory.php",
           target_type="inventory", target_id=new_id)
    return jsonify(item=serialize(db.one(SELECT + " WHERE i.id = %s", (new_id,)), True)), 201


@bp.put("/inventory/<item_id>")
@require("inventory")
def update(item_id):
    db, data, iid = get_db(), body(), valid_id(item_id)
    if not db.one("SELECT id FROM inventory_items WHERE id = %s", (iid,)):
        fail("That item no longer exists.", 404)
    before = db.one(SELECT + " WHERE i.id = %s", (iid,))
    expected_version = data.get("version")
    if expected_version is not None:
        if type(expected_version) is not int or expected_version < 0:
            fail("The item version is invalid.", 400)
        if expected_version != int(before["version"]):
            fail("This item changed elsewhere. Refresh it and try again.", 409)
    v = _clean(db, data, iid)
    sets = ", ".join(f"{c} = %s" for c in COLS)
    stamp = now_str()
    params = _vals(v) + [supplier_id(db, v["supplier"]), stamp]
    where = "id = %s"
    if expected_version is not None:
        where += " AND version = %s"
        params.extend([iid, expected_version])
    else:
        params.append(iid)
    changed = db.run(
        f"UPDATE inventory_items SET {sets}, supplier_id = %s, updated_at = %s, version = version + 1 "
        f"WHERE {where}",
        params,
    )
    if changed != 1:
        fail("This item changed elsewhere. Refresh it and try again.", 409)
    changes = [f"{label}: {old} → {new}" for label, old, new in (
        ("Name", before["name"], v["name"]), ("Item code", before["sku"], v["sku"]), ("Stock", before["stock"], v["stock"]),
        ("Supplier cost", f"₱{num(before['supplier_price']):.2f}", f"₱{v['supplier_price']}"),
        ("Retail", f"₱{num(before['retail_price']):.2f}", f"₱{v['retail_price']}"),
        ("Wholesale", f"₱{num(before['wholesale_price']):.2f}", f"₱{v['wholesale_price']}"),
        ("Special", f"₱{num(before['special_price']):.2f}", f"₱{v['special_price']}"),
        ("Supplier", before["supplier_name"] or "", v["supplier"])) if str(old) != str(new)]
    previous = {key: before[key] for key in ("name", "brand", "sku", "category", "stock", "uom",
                                             "supplier_price", "retail_price", "wholesale_price", "special_price")}
    previous["supplier"] = before["supplier_name"] or ""
    updated = {key: v[key] for key in ("name", "brand", "sku", "category", "stock", "uom",
                                       "supplier_price", "retail_price", "wholesale_price", "special_price", "supplier")}
    log("Edited Item Inventory", "Inventory", f"Edited {v['name']} ({v['sku']}).\n" + ("\n".join(changes) or "Only minor details changed."),
        affected_type="inventory", affected_id=iid, previous=previous, updated=updated)
    notify("inventory", f"Inventory item updated: {v['name']}", f"{actor_name()} updated SKU {v['sku']}.", "inventory.php",
           target_type="inventory", target_id=iid)
    return jsonify(item=serialize(db.one(SELECT + " WHERE i.id = %s", (iid,)), True))


@bp.post("/inventory/<item_id>/move")
@require("inventory")
def move(item_id):
    """Swaps this item's position with `neighborId` (the next/previous row the person sees)."""
    db, iid = get_db(), valid_id(item_id)
    nid = valid_id(body().get("neighborId"))
    a = db.one("SELECT id, sort_order, name FROM inventory_items WHERE id = %s", (iid,))
    b = db.one("SELECT id, sort_order FROM inventory_items WHERE id = %s", (nid,))
    if not a or not b:
        fail("That item no longer exists.", 404)
    item_name = a["name"]
    # Give everything a distinct position first so two items that shared one still swap properly.
    for pos, row in enumerate(db.all("SELECT id FROM inventory_items ORDER BY sort_order, id"), 1):
        db.run("UPDATE inventory_items SET sort_order = %s WHERE id = %s", (pos, row["id"]))
    a, b = (db.one("SELECT id, sort_order FROM inventory_items WHERE id = %s", (x,)) for x in (iid, nid))
    db.run("UPDATE inventory_items SET sort_order = %s WHERE id = %s", (b["sort_order"], a["id"]))
    db.run("UPDATE inventory_items SET sort_order = %s WHERE id = %s", (a["sort_order"], b["id"]))
    if iid != nid:
        log("Reordered Inventory", "Inventory", f"Reordered {item_name}.")
        notify("inventory", "Inventory order updated", f"{actor_name()} changed the position of {item_name}.", "inventory.php",
               target_type="inventory", target_id=iid)
    return jsonify(ok=True)


@bp.delete("/inventory/<item_id>")
@require("inventory")
def delete(item_id):
    db, iid = get_db(), valid_id(item_id)
    row = db.one(SELECT + " WHERE i.id = %s", (iid,))
    if not row:
        fail("That item no longer exists.", 404)
    archive_id = archive.add("inventory", iid, row["name"], row["sku"], row)
    db.run("DELETE FROM inventory_items WHERE id = %s", (iid,))
    log("Deleted Item Inventory", "Inventory", f"Moved {row['name']} ({row['sku']}) to the Archive.")
    notify("inventory", f"Inventory item archived: {row['name']}", f"{actor_name()} moved SKU {row['sku']} to the Archive.", "archive.php",
           target_type="archive", target_id=archive_id)
    return jsonify(ok=True)


def restore(db, p):
    if db.one("SELECT id FROM inventory_items WHERE LOWER(sku) = %s", (p["sku"].lower(),)):
        raise IntegrityError("sku in use")
    sid = supplier_id(db, p["supplier_name"]) if p.get("supplier_name") else None
    top = db.one("SELECT MAX(sort_order) AS m FROM inventory_items")
    p = {**p, "sort_order": (top["m"] or 0) + 1, "supplier_id": sid}
    insert_row(db, "inventory_items", p, ["id", "name", "brand", "sku", "category", "stock", "uom", "supplier_price",
                                          "retail_markup", "wholesale_markup", "special_markup", "retail_price",
                                          "wholesale_price", "special_price", "supplier_link", "threshold", "notes", "image",
                                          "sort_order", "created_at", "updated_at", "supplier_id"])