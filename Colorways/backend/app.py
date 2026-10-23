"""Colorways backend (Flask + MySQL) — inventory API.

Run:
    pip install -r requirements.txt
    copy .env.example .env        (edit the DB_* values if needed)
    mysql -u root -p < schema.sql
    python app.py

Then open http://localhost:5000/html/inventory.html  (Flask also serves the front end).
"""
import os
import re
from contextlib import contextmanager
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

import pymysql
from pymysql.cursors import DictCursor
from flask import Flask, jsonify, request, send_from_directory, abort
from flask_cors import CORS

try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).with_name(".env"))
except ImportError:  # python-dotenv is optional
    pass

ROOT = Path(__file__).resolve().parent.parent          # the Colorways/ folder
STATIC_DIRS = {"html", "css", "js", "Images"}

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024     # uploaded images are resized client-side; this is a safety cap
app.json.ensure_ascii = False
CORS(app, resources={r"/api/*": {"origins": "*"}})     # lets the pages work from Live Server / file:// too

DB = {
    "host": os.getenv("DB_HOST", "127.0.0.1"),
    "port": int(os.getenv("DB_PORT", "3306")),
    "user": os.getenv("DB_USER", "root"),
    "password": os.getenv("DB_PASSWORD", ""),
    "database": os.getenv("DB_NAME", "colorways"),
    "charset": "utf8mb4",
    "cursorclass": DictCursor,
    "autocommit": False,
}


@contextmanager
def db():
    """One connection per request; commits on success, rolls back on error."""
    conn = pymysql.connect(**DB)
    try:
        with conn.cursor() as cur:
            yield cur
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


# ---------------------------------------------------------------- helpers

class ApiError(Exception):
    def __init__(self, message, status=400, field=None):
        super().__init__(message)
        self.message, self.status, self.field = message, status, field


@app.errorhandler(ApiError)
def handle_api_error(err):
    return jsonify({"error": err.message, "field": err.field}), err.status


@app.errorhandler(pymysql.err.OperationalError)
def handle_db_down(err):
    app.logger.error("Database error: %s", err)
    return jsonify({"error": "Can't reach the database. Is MySQL running and is schema.sql imported?"}), 503


@app.errorhandler(413)
def too_large(_):
    return jsonify({"error": "That request is too large."}), 413


def money(value):
    return float(Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def price(supplier_price, markup):
    return money(Decimal(str(supplier_price)) * (1 + Decimal(str(markup)) / 100))


ITEM_SELECT = """
    SELECT i.id, i.name, i.brand, i.sku, i.category, COALESCE(s.name, '') AS supplier,
           i.stock, i.uom, i.supplier_price, i.retail_price, i.wholesale_price, i.special_price,
           i.retail_markup, i.wholesale_markup, i.special_markup,
           i.supplier_link, i.threshold, i.notes, COALESCE(i.image, '') AS image
    FROM items i LEFT JOIN suppliers s ON s.id = i.supplier_id
"""


def item_json(row):
    return {
        "id": str(row["id"]),
        "name": row["name"], "brand": row["brand"], "sku": row["sku"], "category": row["category"],
        "supplier": row["supplier"], "stock": int(row["stock"]), "uom": row["uom"],
        "supplierPrice": float(row["supplier_price"]),
        "retailPrice": float(row["retail_price"]),
        "wholesalePrice": float(row["wholesale_price"]),
        "specialPrice": float(row["special_price"]),
        "retailMarkup": float(row["retail_markup"]),
        "wholesaleMarkup": float(row["wholesale_markup"]),
        "specialMarkup": float(row["special_markup"]),
        "supplierLink": row["supplier_link"], "threshold": int(row["threshold"]),
        "notes": row["notes"], "image": row["image"],
    }


def supplier_json(row):
    return {"id": str(row["id"]), "name": row["name"]}


def fetch_item(cur, item_id):
    cur.execute(ITEM_SELECT + " WHERE i.id = %s", (item_id,))
    row = cur.fetchone()
    if not row:
        raise ApiError("Item not found.", 404)
    return item_json(row)


def to_int(value, label, field, minimum=0):
    try:
        n = float(value)
    except (TypeError, ValueError):
        raise ApiError(f"{label} must be a number.", 422, field)
    if n != int(n) or n < minimum:
        raise ApiError(f"{label} must be a whole number, {minimum} or more.", 422, field)
    return int(n)


def to_decimal(value, label, field, maximum=None):
    try:
        n = Decimal(str(value))
    except Exception:
        raise ApiError(f"{label} must be a number.", 422, field)
    if not n.is_finite() or n < 0 or (maximum is not None and n > maximum):
        raise ApiError(f"{label} must be 0 or more" + (f" and at most {maximum}." if maximum else "."), 422, field)
    return n


def clean_item(cur, data, item_id=None):
    """Validate a request body and return column values (prices are always recomputed here)."""
    if not isinstance(data, dict):
        raise ApiError("Invalid request.")
    text = lambda key, limit: str(data.get(key) or "").strip()[:limit]

    name = text("name", 80)
    sku = text("sku", 30)
    if not name:
        raise ApiError("Enter the item name.", 422, "name")
    if not sku:
        raise ApiError("Enter the SKU or item code.", 422, "sku")

    cur.execute("SELECT id FROM items WHERE LOWER(sku) = LOWER(%s) AND id <> %s", (sku, item_id or 0))
    if cur.fetchone():
        raise ApiError("Another item already uses this SKU.", 409, "sku")

    supplier_name = text("supplier", 60)
    cur.execute("SELECT id FROM suppliers WHERE LOWER(name) = LOWER(%s)", (supplier_name,))
    supplier = cur.fetchone()
    if not supplier:
        raise ApiError("Choose a supplier.", 422, "supplier")

    supplier_price = to_decimal(data.get("supplierPrice"), "Supplier price", "supplierPrice")
    retail_m = to_decimal(data.get("retailMarkup"), "Retail markup", "retailMarkup", Decimal(10000))
    wholesale_m = to_decimal(data.get("wholesaleMarkup"), "Wholesale markup", "wholesaleMarkup", Decimal(10000))
    special_m = to_decimal(data.get("specialMarkup"), "Special markup", "specialMarkup", Decimal(10000))

    link = text("supplierLink", 500)
    if link and not re.match(r"^https?://", link, re.I):
        raise ApiError("Enter a valid link beginning with http:// or https://.", 422, "supplierLink")

    image = str(data.get("image") or "")
    if image and not (image.startswith("data:image/") or image.startswith("../Images/")):
        raise ApiError("Unsupported image.", 422, "image")

    return {
        "name": name, "brand": text("brand", 60), "sku": sku,
        "category": text("category", 40) or "Uncategorized",
        "supplier_id": supplier["id"],
        "stock": to_int(data.get("stock"), "Stock", "stock"),
        "uom": text("uom", 20) or "pc",
        "supplier_price": money(supplier_price),
        "retail_markup": money(retail_m), "wholesale_markup": money(wholesale_m), "special_markup": money(special_m),
        "retail_price": price(supplier_price, retail_m),
        "wholesale_price": price(supplier_price, wholesale_m),
        "special_price": price(supplier_price, special_m),
        "supplier_link": link,
        "threshold": to_int(data.get("threshold"), "Low stock threshold", "threshold"),
        "notes": text("notes", 500),
        "image": image or None,
    }


# ---------------------------------------------------------------- routes

@app.route("/")
def home():
    return jsonify({"message": "Colorways backend is running!"})


@app.route("/api/test")
def test():
    return jsonify({"status": "success", "message": "Flask API is working!"})


@app.route("/api/health")
def health():
    with db() as cur:
        cur.execute("SELECT COUNT(*) AS n FROM items")
        return jsonify({"status": "ok", "items": cur.fetchone()["n"]})


@app.get("/api/inventory")
def inventory_all():
    """Everything the Inventory page needs in one request."""
    with db() as cur:
        cur.execute(ITEM_SELECT + " ORDER BY i.position, i.id")
        items = [item_json(r) for r in cur.fetchall()]
        cur.execute("SELECT id, name FROM suppliers ORDER BY id")
        suppliers = [supplier_json(r) for r in cur.fetchall()]
    return jsonify({"items": items, "suppliers": suppliers})


@app.post("/api/suppliers")
def supplier_create():
    name = re.sub(r"\s+", " ", str((request.get_json(silent=True) or {}).get("name") or "")).strip()[:60]
    if not name:
        raise ApiError("Enter the supplier name.", 422, "name")
    with db() as cur:
        cur.execute("SELECT id FROM suppliers WHERE LOWER(name) = LOWER(%s)", (name,))
        if cur.fetchone():
            raise ApiError("A supplier with this name already exists.", 409, "name")
        cur.execute("INSERT INTO suppliers (name) VALUES (%s)", (name,))
        return jsonify(supplier_json({"id": cur.lastrowid, "name": name})), 201


COLUMNS = ["name", "brand", "sku", "category", "supplier_id", "stock", "uom", "supplier_price",
           "retail_markup", "wholesale_markup", "special_markup", "retail_price", "wholesale_price",
           "special_price", "supplier_link", "threshold", "notes", "image"]


@app.post("/api/items")
def item_create():
    with db() as cur:
        v = clean_item(cur, request.get_json(silent=True))
        cur.execute("SELECT COALESCE(MAX(position), 0) + 1 AS p FROM items")
        v["position"] = cur.fetchone()["p"]
        cols = COLUMNS + ["position"]
        cur.execute(f"INSERT INTO items ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))})",
                    [v[c] for c in cols])
        return jsonify(fetch_item(cur, cur.lastrowid)), 201


@app.put("/api/items/<int:item_id>")
def item_update(item_id):
    with db() as cur:
        fetch_item(cur, item_id)  # 404 if missing
        v = clean_item(cur, request.get_json(silent=True), item_id)
        cur.execute(f"UPDATE items SET {', '.join(c + ' = %s' for c in COLUMNS)} WHERE id = %s",
                    [v[c] for c in COLUMNS] + [item_id])
        return jsonify(fetch_item(cur, item_id))


@app.delete("/api/items/<int:item_id>")
def item_delete(item_id):
    with db() as cur:
        cur.execute("DELETE FROM items WHERE id = %s", (item_id,))
        if not cur.rowcount:
            raise ApiError("Item not found.", 404)
    return jsonify({"deleted": item_id})


@app.post("/api/items/swap")
def item_swap():
    """Swap the table position of two items (Move Up / Move Down)."""
    data = request.get_json(silent=True) or {}
    try:
        a, b = int(data.get("a")), int(data.get("b"))
    except (TypeError, ValueError):
        raise ApiError("Invalid request.")
    with db() as cur:
        cur.execute("SELECT id, position FROM items WHERE id IN (%s, %s) FOR UPDATE", (a, b))
        rows = {r["id"]: r["position"] for r in cur.fetchall()}
        if a == b or len(rows) != 2:
            raise ApiError("Item not found.", 404)
        cur.execute("UPDATE items SET position = %s WHERE id = %s", (rows[b], a))
        cur.execute("UPDATE items SET position = %s WHERE id = %s", (rows[a], b))
        if rows[a] == rows[b]:  # legacy ties: fall back to making them distinct
            cur.execute("UPDATE items SET position = position + 1 WHERE id = %s", (a,))
    return jsonify({"swapped": [a, b]})


# Serve the front end from the same origin: http://localhost:5000/html/inventory.html
@app.route("/<path:filename>")
def static_files(filename):
    top = filename.split("/", 1)[0]
    if top not in STATIC_DIRS:
        abort(404)
    return send_from_directory(ROOT, filename)


if __name__ == "__main__":
    app.run(debug=True, port=5000)
