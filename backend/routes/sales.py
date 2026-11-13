"""Sales report: every ordered quotation (status Approved or Sent) counts as a sale, delivered or not.

Pending and Rejected quotations are only proposals, and a quotation the administrator marked Cancelled fell
through, so none of those are counted. Change SALE_STATUSES in security.py to count sales differently."""
import re
from collections import defaultdict
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request, Response

from db import get_db, num
from pdfgen import build_sales_pdf
from security import SALE_STATUSES, fail, require

bp = Blueprint("sales", __name__, url_prefix="/api")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _day(value):
    return str(value)[:10]


def build(db, start=None, end=None, include_all_orders=False):
    """The whole report for quotations dated start..end (both optional, YYYY-MM-DD)."""
    where = "q.status IN (%s) AND q.delivery_status <> %%s" % ", ".join(["%s"] * len(SALE_STATUSES))
    params = list(SALE_STATUSES) + ["Cancelled"]
    if start:
        where, params = where + " AND q.quote_date >= %s", params + [start]
    if end:
        where, params = where + " AND q.quote_date <= %s", params + [end]

    orders = db.all("SELECT q.id, q.quotation_no, q.company, q.client, q.status, q.delivery_status, q.quote_date, q.total "
                    f"FROM quotations q WHERE {where} ORDER BY q.quote_date DESC, q.id DESC", params)
    lines = db.all("SELECT qi.item_id, qi.name, qi.uom, qi.qty, qi.amount, i.sku, i.category "
                   "FROM quotation_items qi JOIN quotations q ON q.id = qi.quotation_id "
                   f"LEFT JOIN inventory_items i ON i.id = qi.item_id WHERE {where}", params)

    revenue = sum(num(o["total"]) for o in orders)
    delivered = [o for o in orders if o["delivery_status"] == "Delivered"]
    awaiting = [o for o in orders if o["delivery_status"] != "Delivered"]

    items = {}
    for ln in lines:   # items kept in Inventory are grouped by item; free-typed lines by name
        key = ("id", ln["item_id"]) if ln["item_id"] else ("name", ln["name"].strip().lower())
        row = items.setdefault(key, {"itemId": str(ln["item_id"] or ""), "sku": ln["sku"] or "", "name": ln["name"],
                                     "category": ln["category"] or "", "uom": ln["uom"] or "", "units": 0, "revenue": 0.0})
        row["units"] += int(ln["qty"])
        row["revenue"] += num(ln["amount"])
    item_rows = sorted(items.values(), key=lambda r: (-r["revenue"], r["name"].lower()))

    months = defaultdict(lambda: {"orders": 0, "revenue": 0.0})
    for o in orders:
        m = months[_day(o["quote_date"])[:7]]
        m["orders"] += 1
        m["revenue"] += num(o["total"])

    today = datetime.now(timezone.utc).strftime("%Y-%m")
    this_month = months.get(today, {"orders": 0, "revenue": 0.0})
    return {
        "range": {"from": start or "", "to": end or ""},
        "countsStatuses": list(SALE_STATUSES),
        "summary": {
            "orders": len(orders), "units": sum(r["units"] for r in item_rows), "revenue": revenue,
            "delivered": {"orders": len(delivered), "revenue": sum(num(o["total"]) for o in delivered)},
            "awaiting": {"orders": len(awaiting), "revenue": sum(num(o["total"]) for o in awaiting)},
            "thisMonth": {"orders": this_month["orders"], "revenue": this_month["revenue"]},
        },
        "items": item_rows,
        "months": [{"month": k, **v} for k, v in sorted(months.items(), reverse=True)],
        "orders": [{"id": str(o["id"]), "quotationNo": o["quotation_no"], "company": o["company"], "client": o["client"],
                    "status": o["status"], "deliveryStatus": o["delivery_status"] or "", "date": _day(o["quote_date"]),
                    "total": num(o["total"])} for o in (orders if include_all_orders else orders[:100])],
    }


def overview(db):
    """The small summary on the dashboard (all time + this month + best sellers)."""
    full = build(db)
    return {"summary": full["summary"], "topItems": full["items"][:5], "months": full["months"][:6],
            "countsStatuses": full["countsStatuses"]}


@bp.get("/sales")
@require("inventory")
def report():
    start, end = request.args.get("from", "").strip(), request.args.get("to", "").strip()
    _validate_range(start, end)
    return jsonify(build(get_db(), start or None, end or None))


def _validate_range(start, end):
    for value in (start, end):
        if value and not DATE_RE.match(value):
            fail("Use the date format YYYY-MM-DD.")
    if start and end and start > end:
        fail("The start date must not be after the end date.")


@bp.get("/sales/pdf")
@require("inventory")
def download_report():
    start, end = request.args.get("from", "").strip(), request.args.get("to", "").strip()
    _validate_range(start, end)
    report_data = build(get_db(), start or None, end or None, include_all_orders=True)
    return Response(build_sales_pdf(report_data), mimetype="application/pdf",
                    headers={"Content-Disposition": 'attachment; filename="Sales-Report.pdf"'})
