import json
import unittest
from unittest.mock import patch

import app


class InventoryDatabase:
    def __init__(self):
        self.items = {}
        self.suppliers = {}


class InventoryCursor:
    def __init__(self, database):
        self.database = database
        self.result = None

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def execute(self, statement, parameters=None):
        parameters = parameters or ()
        if statement.startswith("SELECT * FROM inventory_items"):
            self.result = [
                self.database.items[item_id]
                for item_id in sorted(self.database.items, key=lambda key: self.database.items[key]["sort_order"])
            ]
        elif statement.startswith("SELECT id, name FROM inventory_suppliers"):
            self.result = [
                {"id": supplier_id, "name": record["name"]}
                for supplier_id, record in sorted(self.database.suppliers.items(), key=lambda entry: entry[1]["name"])
            ]
        elif statement.startswith("SELECT id FROM inventory_items"):
            self.result = next(iter(self.database.items.values()), None)
        elif statement == "DELETE FROM inventory_items":
            self.database.items.clear()
        elif statement == "DELETE FROM inventory_suppliers":
            self.database.suppliers.clear()
        elif statement.startswith("INSERT INTO inventory_items"):
            (
                item_id, sku, sort_order, name, brand, category, supplier, stock, uom,
                supplier_price, retail_price, wholesale_price, special_price, retail_markup,
                wholesale_markup, special_markup, supplier_link, threshold, notes, image,
            ) = parameters
            self.database.items[item_id] = dict(
                id=item_id, sku=sku, sort_order=sort_order, name=name, brand=brand,
                category=category, supplier=supplier, stock=stock, uom=uom,
                supplier_price=supplier_price, retail_price=retail_price,
                wholesale_price=wholesale_price, special_price=special_price,
                retail_markup=retail_markup, wholesale_markup=wholesale_markup,
                special_markup=special_markup, supplier_link=supplier_link,
                threshold=threshold, notes=notes, image=image,
            )
        elif statement.startswith("INSERT INTO inventory_suppliers"):
            supplier_id, name = parameters
            self.database.suppliers[supplier_id] = {"name": name}

    def fetchone(self):
        return self.result

    def fetchall(self):
        return self.result or []


class InventoryConnection:
    def __init__(self, database):
        self.database = database

    def cursor(self):
        return InventoryCursor(self.database)

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass


class InventoryApiTests(unittest.TestCase):
    def setUp(self):
        self.original_db_ready = app.app.config["DB_READY"]
        app.app.config["DB_READY"] = True
        self.database = InventoryDatabase()
        self.user = {
            "id": "test-user-id",
            "name": "Test Admin",
            "email": "admin@example.com",
            "role": "admin",
            "access": "{}",
        }
        self.client = app.app.test_client()
        with self.client.session_transaction() as session:
            session["user_id"] = self.user["id"]
        self.user_patch = patch.object(app, "find_user_by_id", return_value=self.user)
        self.connect_patch = patch.object(
            app,
            "connect",
            side_effect=lambda: InventoryConnection(self.database),
        )
        self.user_patch.start()
        self.connect_patch.start()
        self.addCleanup(self.user_patch.stop)
        self.addCleanup(self.connect_patch.stop)
        self.addCleanup(app.app.config.update, {"DB_READY": self.original_db_ready})

    def inventory(self):
        return {
            "items": [
                {
                    "id": "item-1",
                    "name": "A4 paper",
                    "sku": "PAPER-1",
                    "brand": "Double A",
                    "category": "Paper",
                    "supplier": "Supplier A",
                    "stock": 24,
                    "uom": "ream",
                    "supplierPrice": 180,
                    "retailPrice": 198,
                    "wholesalePrice": 189,
                    "specialPrice": 184,
                    "image": "paper.svg",
                },
            ],
            "suppliers": [{"id": "supplier-1", "name": "Supplier A"}],
        }

    def test_inventory_and_suppliers_are_persisted_and_updated(self):
        saved = self.client.put("/api/inventory", json=self.inventory())
        self.assertEqual(saved.status_code, 200)

        loaded = self.client.get("/api/inventory")
        self.assertEqual(loaded.status_code, 200)
        self.assertEqual(loaded.get_json()["items"][0]["sku"], "PAPER-1")
        self.assertEqual(loaded.get_json()["suppliers"][0]["name"], "Supplier A")

        updated = self.inventory()
        updated["items"][0]["stock"] = 12
        updated_response = self.client.put("/api/inventory", json=updated)
        self.assertEqual(updated_response.status_code, 200)
        self.assertEqual(self.client.get("/api/inventory").get_json()["items"][0]["stock"], 12)

    def test_legacy_inventory_import_only_populates_empty_database(self):
        imported = self.client.post("/api/inventory/import", json=self.inventory())
        self.assertEqual(imported.status_code, 201)

        duplicate_import = self.client.post("/api/inventory/import", json=self.inventory())
        self.assertEqual(duplicate_import.status_code, 409)

    def test_uploaded_image_data_is_not_limited_to_varchar_length(self):
        inventory = self.inventory()
        inventory["items"][0]["image"] = f"data:image/jpeg;base64,{'A' * 2000}"

        saved = self.client.put("/api/inventory", json=inventory)

        self.assertEqual(saved.status_code, 200)
        self.assertEqual(self.client.get("/api/inventory").get_json()["items"][0]["image"], inventory["items"][0]["image"])

    def test_employee_requires_inventory_access_to_write(self):
        self.user.update({"role": "employee", "access": json.dumps({"quotation": True})})
        self.assertEqual(self.client.get("/api/inventory").status_code, 200)
        self.assertEqual(self.client.put("/api/inventory", json=self.inventory()).status_code, 403)

    def test_invalid_duplicate_skus_are_rejected(self):
        inventory = self.inventory()
        inventory["items"].append({**inventory["items"][0], "id": "item-2", "sku": "paper-1"})
        response = self.client.put("/api/inventory", json=inventory)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.database.items, {})


if __name__ == "__main__":
    unittest.main()
