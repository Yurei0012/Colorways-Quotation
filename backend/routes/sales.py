"""Sales reports for quotations marked Ordered."""
import re
from collections import defaultdict
from datetime import datetime, timezone

from flask import Blueprint, Response, jsonify, request

from db import get_db, num
from pdfgen import build_sales_pdf
from security import fail, require

bp = Blueprint("sales", __name__, url_prefix="/api")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
SALE_STATUS = "Ordered"


def _validate_range(start, end):
    for value in (start, end):
        if value:
            if not DATE_RE.fullmatch(value):
                fail("Use the date format YYYY-MM-DD.")
            try:
                datetime.strptime(value, "%Y-%m-%d")
            except ValueError:
                fail("Enter a valid calendar date.")
    if start and end and start > end:
        fail("The start date must not be after the end date.")


def build(db, start=None, end=None, include_all_orders=False):
    where = "q.status = %s"
    params = [SALE_STATUS]
    if start:
        where += " AND q.quote_date >= %s"
        params.append(start)
    if end:
        where += " AND q.quote_date <= %s"
        params.append(end)

    orders = db.all(
        "SELECT q.id, q.quotation_no, q.company, q.client, q.status, q.quote_date, q.total "
        f"FROM quotations q WHERE {where} ORDER BY q.quote_date DESC, q.id DESC",
        params,
    )
    lines = db.all(
        "SELECT qi.item_id, qi.name, qi.uom, qi.qty, qi.amount, q.quote_date, qi.sku, i.category "
        "FROM quotation_items qi JOIN quotations q ON q.id = qi.quotation_id "
        f"LEFT JOIN inventory_items i ON i.id = qi.item_id WHERE {where}",
        params,
    )

    items = {}
    for line in lines:
        key = ("id", line["item_id"]) if line["item_id"] else ("name", line["name"].strip().lower())
        item = items.setdefault(key, {
            "itemId": str(line["item_id"] or ""),
            "sku": line["sku"] or "",
            "name": line["name"],
            "category": line["category"] or "",
            "uom": line["uom"] or "",
            "units": 0,
            "revenue": 0.0,
        })
        item["units"] += int(line["qty"])
        item["revenue"] += num(line["amount"])
    item_rows = sorted(items.values(), key=lambda item: (-item["revenue"], item["name"].lower()))

    months = defaultdict(lambda: {"orders": 0, "revenue": 0.0, "units": 0})
    for order in orders:
        month = str(order["quote_date"])[:7]
        months[month]["orders"] += 1
        months[month]["revenue"] += num(order["total"])
    for line in lines:
        months[str(line["quote_date"])[:7]]["units"] += int(line["qty"])

    current_month = datetime.now(timezone.utc).strftime("%Y-%m")
    current_month_summary = months.get(current_month, {"orders": 0, "revenue": 0.0, "units": 0})
    return {
        "range": {"from": start or "", "to": end or ""},
        "countsStatuses": [SALE_STATUS],
        "summary": {
            "orders": len(orders),
            "units": sum(item["units"] for item in item_rows),
            "revenue": sum(num(order["total"]) for order in orders),
            "thisMonth": {
                "orders": current_month_summary["orders"],
                "revenue": current_month_summary["revenue"],
                "units": current_month_summary["units"],
            },
        },
        "items": item_rows,
        "months": [{"month": month, **data} for month, data in sorted(months.items(), reverse=True)],
        "orders": [
            {
                "id": str(order["id"]),
                "quotationNo": order["quotation_no"],
                "company": order["company"],
                "client": order["client"],
                "status": order["status"],
                "date": str(order["quote_date"])[:10],
                "total": num(order["total"]),
            }
            for order in (orders if include_all_orders else orders[:100])
        ],
    }


def overview(db):
    report = build(db)
    return {
        "summary": report["summary"],
        "topItems": report["items"][:5],
        "months": report["months"][:6],
        "countsStatuses": report["countsStatuses"],
    }


@bp.get("/sales")
@require("inventory")
def report():
    start = request.args.get("from", "").strip()
    end = request.args.get("to", "").strip()
    _validate_range(start, end)
    return jsonify(build(get_db(), start or None, end or None))


@bp.get("/sales/pdf")
@require("inventory")
def download_report():
    start = request.args.get("from", "").strip()
    end = request.args.get("to", "").strip()
    _validate_range(start, end)
    data = build(get_db(), start or None, end or None, include_all_orders=True)
    filename = f"SalesReport_{datetime.now().strftime('%Y-%m-%d')}.pdf"
    return Response(
        build_sales_pdf(data),
        mimetype="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
