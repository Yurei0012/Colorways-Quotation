"""Insert 10 sample clients and 10 sample inventory items.

The seed is idempotent: rerunning it skips records that already use the same
contact/company pair or item name. Seeded item SKUs are INV-003 through INV-012.
"""

from decimal import Decimal, ROUND_HALF_UP

from app import create_app
from db import get_db, now_str


CLIENTS = [
    ("Ana Reyes", "Bright Office Solutions", "123-456-789-001", "Quezon City, Metro Manila", "0917-100-0001", "028-100-0001", "Purchasing Manager", "Office Supplies", "30 days"),
    ("Marco Santos", "Santos Trading Corp.", "234-567-890-002", "Makati City, Metro Manila", "0917-100-0002", "028-100-0002", "Owner", "Trading", "15 days"),
    ("Liza Cruz", "Northstar School Supplies", "345-678-901-003", "Caloocan City, Metro Manila", "0917-100-0003", "028-100-0003", "Operations Head", "Education", "COD"),
    ("Daniel Ramos", "Metro Printworks", "456-789-012-004", "Pasig City, Metro Manila", "0917-100-0004", "028-100-0004", "Sales Director", "Printing", "30 days"),
    ("Jessa Lim", "Evergreen Books and Stationery", "567-890-123-005", "Manila, Metro Manila", "0917-100-0005", "028-100-0005", "Store Manager", "Retail", "15 days"),
    ("Kevin Flores", "Summit Corporate Services", "678-901-234-006", "Taguig City, Metro Manila", "0917-100-0006", "028-100-0006", "Administrator", "Corporate Services", "30 days"),
    ("Nina Garcia", "Golden Oak Learning Center", "789-012-345-007", "Pasay City, Metro Manila", "0917-100-0007", "028-100-0007", "Principal", "Education", "45 days"),
    ("Paul Mendoza", "Ace Packaging Depot", "890-123-456-008", "Valenzuela City, Metro Manila", "0917-100-0008", "028-100-0008", "Procurement Officer", "Packaging", "15 days"),
    ("Mia Torres", "Bluewave Marketing Group", "901-234-567-009", "Mandaluyong City, Metro Manila", "0917-100-0009", "028-100-0009", "Marketing Lead", "Advertising", "30 days"),
    ("Ryan Velasco", "Prime Campus Bookstore", "012-345-678-010", "San Juan, Metro Manila", "0917-100-0010", "028-100-0010", "Owner", "Retail", "COD"),
]

ITEMS = [
    ("A4 Bond Paper 70gsm", "PaperPlus", "Paper", "Unison Paper Trading", "ream", 120, 10, "250 Sheets, 70gsm"),
    ("A4 Bond Paper 80gsm", "PaperPlus", "Paper", "Unison Paper Trading", "ream", 110, 10, "250 Sheets, 80gsm"),
    ("Gel Pen 0.5mm Black", "M&G", "Writing Instruments", "Metro School Depot", "pc", 80, 20, "Quick-dry gel ink"),
    ("Gel Pen 0.5mm Blue", "M&G", "Writing Instruments", "Metro School Depot", "pc", 75, 20, "Quick-dry gel ink"),
    ("Clear Folder A4", "Crown", "Folders", "OfficeMart Wholesalers", "pc", 200, 30, "Transparent A4 plastic folder"),
    ("Clear Book 20 Pages", "Crown", "Binders", "OfficeMart Wholesalers", "pc", 60, 15, "20-pocket clear display book"),
    ("Stapler with Remover", "KW Trio", "Office Equipment", "Metro School Depot", "pc", 45, 8, "Compact desktop stapler"),
    ("Packing Tape 48mm Clear", "Best Buy", "Packaging", "Prime Packaging Supply", "roll", 90, 15, "48mm x 50m clear tape"),
    ("Permanent Marker Black", "Pilot", "Writing Instruments", "Metro School Depot", "pc", 70, 15, "Fine permanent marker"),
    ("Self-Adhesive Label 100s", "Crown", "Labels", "OfficeMart Wholesalers", "pack", 55, 12, "White self-adhesive labels"),
]


def price(cost, markup):
    return (cost * (Decimal("1") + markup / Decimal("100"))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def main():
    app = create_app()
    with app.app_context():
        db = get_db()
        stamp = now_str()

        client_count = 0
        company_codes = {}
        for name, company, tin, address, mobile, landline, designation, industry, terms in CLIENTS:
            existing = db.one(
                "SELECT id FROM clients WHERE LOWER(name) = %s AND LOWER(company) = %s",
                (name.lower(), company.lower()),
            )
            if existing:
                continue

            code = company_codes.get(company.lower())
            if not code:
                code_row = db.one(
                    "SELECT company_code FROM clients WHERE LOWER(company) = %s AND company_code <> %s",
                    (company.lower(), ""),
                )
                if code_row:
                    code = code_row["company_code"]
                else:
                    top = 0
                    for row in db.all("SELECT company_code FROM clients WHERE company_code LIKE %s", ("CMP-%",)):
                        try:
                            top = max(top, int(row["company_code"][4:]))
                        except (TypeError, ValueError):
                            pass
                    code = f"CMP-{top + 1:04d}"
                company_codes[company.lower()] = code

            db.run(
                "INSERT INTO clients (name, company, company_code, tin_number, address, mobile, landline, "
                "designation, industry, payment_terms, created_at, updated_at) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                (name, company, code, tin, address, mobile, landline, designation, industry, terms, stamp, stamp),
            )
            client_count += 1

        item_count = 0
        top = db.one("SELECT MAX(sort_order) AS m FROM inventory_items")
        sort_order = int(top["m"] or 0)
        for sku_number, item in enumerate(ITEMS, start=3):
            name, brand, category, supplier_name, uom, stock, cost_value, notes = item
            sku = f"INV-{sku_number:03d}"
            existing = db.one(
                "SELECT id FROM inventory_items WHERE LOWER(name) = %s AND LOWER(brand) = %s",
                (name.lower(), brand.lower()),
            )
            if existing:
                collision = db.one("SELECT id FROM inventory_items WHERE LOWER(sku) = %s", (sku.lower(),))
                if collision and collision["id"] != existing["id"]:
                    raise RuntimeError(f"SKU {sku} is already assigned to a different inventory item.")
                db.run("UPDATE inventory_items SET sku = %s, updated_at = %s WHERE id = %s",
                       (sku, stamp, existing["id"]))
                continue
            if db.one("SELECT id FROM inventory_items WHERE LOWER(sku) = %s", (sku.lower(),)):
                continue

            supplier = db.one("SELECT id FROM suppliers WHERE LOWER(name) = %s", (supplier_name.lower(),))
            if supplier:
                supplier_id = supplier["id"]
            else:
                supplier_id = db.run(
                    "INSERT INTO suppliers (name, created_at) VALUES (%s, %s)",
                    (supplier_name, stamp),
                )

            category_key = category.casefold()
            if not db.one("SELECT id FROM inventory_categories WHERE name_key = %s", (category_key,)):
                db.run(
                    "INSERT INTO inventory_categories (name, name_key, created_at) VALUES (%s, %s, %s)",
                    (category, category_key, stamp),
                )

            cost = Decimal(str(cost_value))
            retail_markup = Decimal("15")
            wholesale_markup = Decimal("10")
            special_markup = Decimal("5")
            sort_order += 1
            db.run(
                "INSERT INTO inventory_items (name, brand, sku, category, supplier_id, stock, uom, "
                "supplier_price, retail_markup, wholesale_markup, special_markup, retail_price, "
                "wholesale_price, special_price, supplier_link, threshold, stock_alert_state, notes, "
                "sort_order, created_at, updated_at) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                (
                    name, brand, sku, category, supplier_id, stock, uom, str(cost),
                    str(retail_markup), str(wholesale_markup), str(special_markup),
                    str(price(cost, retail_markup)), str(price(cost, wholesale_markup)),
                    str(price(cost, special_markup)), "", 8, "normal", notes,
                    sort_order, stamp, stamp,
                ),
            )
            item_count += 1

        db.commit()
        print(f"Added {client_count} clients and {item_count} inventory items.")


if __name__ == "__main__":
    main()
