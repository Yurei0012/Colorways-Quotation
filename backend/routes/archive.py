"""Soft delete. Deleting anything moves a full copy into the `archive` table; an administrator can then
restore it or delete it for good (hard delete)."""
import json

from flask import Blueprint, jsonify, request

from db import IntegrityError, get_db, iso, now_str
from security import actor_name, current_user, fail, log, notify, require, valid_id

bp = Blueprint("archive", __name__, url_prefix="/api")

TYPE_LABELS = {"employee": "Employee", "client": "Client", "inventory": "Inventory item",
               "quotation": "Quotation", "preset": "Preset", "supplier": "Supplier", "category": "Category"}
RESTORE_DESTINATIONS = {
    "employee": ("employees.php", "employee"),
    "client": ("clients.php", "client"),
    "inventory": ("inventory.php", "inventory"),
    "quotation": ("savedquotations.php", "quotation"),
    "preset": ("quotation.php", "preset"),
    "supplier": ("inventory.php", "supplier"),
    "category": ("inventory.php", "category"),
}


def add(entity_type, entity_id, title, subtitle, payload):
    user = current_user()
    return get_db().run(
        "INSERT INTO archive (entity_type, entity_id, title, subtitle, payload, deleted_by_id, deleted_by, deleted_at) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
        (entity_type, entity_id, title[:255], subtitle[:255], json.dumps(payload, default=str),
         user["id"] if user else None, actor_name(user), now_str()))


def _row(r):
    return {"id": str(r["id"]), "type": r["entity_type"], "typeLabel": TYPE_LABELS.get(r["entity_type"], r["entity_type"]),
            "title": r["title"], "subtitle": r["subtitle"], "deletedBy": r["deleted_by"], "deletedAt": iso(r["deleted_at"])}


@bp.get("/archive")
@require(admin=True)
def list_archive():
    rows = get_db().all("SELECT id, entity_type, title, subtitle, deleted_by, deleted_at FROM archive ORDER BY id DESC")
    return jsonify(entries=[_row(r) for r in rows])


def _restore(db, entry, payload):
    kind = entry["entity_type"]
    from routes import clients, employees, inventory, quotations
    fn = {"employee": employees.restore, "client": clients.restore, "inventory": inventory.restore,
          "quotation": quotations.restore, "preset": quotations.restore_preset, "supplier": inventory.restore_supplier,
          "category": inventory.restore_category}[kind]
    return fn(db, payload)


@bp.post("/archive/<entry_id>/restore")
@require(admin=True)
def restore(entry_id):
    db = get_db()
    entry = db.one("SELECT * FROM archive WHERE id = %s", (valid_id(entry_id),))
    if not entry:
        fail("That entry is no longer in the archive.", 404)
    try:
        _restore(db, entry, json.loads(entry["payload"]))
    except IntegrityError:
        fail("It can't be restored because something with the same unique value (e-mail, SKU or number) already exists.", 409)
    db.run("DELETE FROM archive WHERE id = %s", (entry["id"],))
    log("Restored from Archive", "Archive", f"Restored {TYPE_LABELS.get(entry['entity_type'])} “{entry['title']}”.")
    link, target_type = RESTORE_DESTINATIONS[entry["entity_type"]]
    notify("archive", f"{TYPE_LABELS.get(entry['entity_type'])} restored", f"{actor_name()} restored “{entry['title']}”.",
           link, target_type=target_type, target_id=entry["entity_id"])
    return jsonify(ok=True)


@bp.delete("/archive/<entry_id>")
@require(admin=True)
def hard_delete(entry_id):
    db = get_db()
    entry = db.one("SELECT * FROM archive WHERE id = %s", (valid_id(entry_id),))
    if not entry:
        fail("That entry is no longer in the archive.", 404)
    db.run("DELETE FROM archive WHERE id = %s", (entry["id"],))
    log("Permanently Deleted", "Archive", f"Permanently deleted {TYPE_LABELS.get(entry['entity_type'])} “{entry['title']}”.")
    notify("archive", "Archive entry permanently deleted", f"{actor_name()} permanently deleted “{entry['title']}”.",
           "archive.php", target_type="archive", target_id=entry["id"])
    return jsonify(ok=True)


@bp.delete("/archive")
@require(admin=True)
def empty():
    kind = request.args.get("type", "")
    db = get_db()
    if kind:
        count = db.run("DELETE FROM archive WHERE entity_type = %s", (kind,))
    else:
        count = db.run("DELETE FROM archive")
    log("Emptied Archive", "Archive", f"Permanently deleted {count} archived entr{'y' if count == 1 else 'ies'}.")
    if count:
        notify("archive", "Archive cleared", f"{actor_name()} permanently deleted {count} archived entr{'y' if count == 1 else 'ies'}.",
               "archive.php", target_type="archive", target_id="summary")
    return jsonify(ok=True, deleted=count)