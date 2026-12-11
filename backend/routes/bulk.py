"""All-or-nothing multi-record operations."""
from flask import Blueprint, jsonify

from routes import archive, clients, employees, inventory, quotations
from security import body, fail, require, s, valid_id

bp = Blueprint("bulk", __name__, url_prefix="/api")

OPERATIONS = {
    "inventory_delete": inventory.delete,
    "client_delete": clients.delete,
    "employee_delete": employees.delete,
    "quotation_delete": quotations.delete,
    "archive_restore": archive.restore,
    "archive_delete": archive.hard_delete,
    "quotation_status": quotations.set_status,
    "employee_access": employees.set_access,
}


@bp.post("/bulk")
@require()
def execute():
    data = body()
    operation = s(data, "operation", 40, True, "a bulk operation")
    if operation not in OPERATIONS:
        fail("That bulk operation is not supported.")
    raw_ids = data.get("ids")
    if not isinstance(raw_ids, list) or not raw_ids:
        fail("Select at least one record.")
    ids = []
    for raw_id in raw_ids:
        record_id = valid_id(raw_id)
        if record_id in ids:
            fail("The selected records contain duplicates.")
        ids.append(record_id)

    fn = OPERATIONS[operation]
    for record_id in ids:
        fn(str(record_id))
    return jsonify(ok=True, operation=operation, processed=len(ids))
