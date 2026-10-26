import json
import unittest
from unittest.mock import patch

import app


class ClientDatabase:
    def __init__(self):
        self.records = {}


class ClientCursor:
    def __init__(self, database):
        self.database = database
        self.result = None
        self.rowcount = 0

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def execute(self, statement, parameters=None):
        parameters = parameters or ()
        self.rowcount = 0
        if statement.startswith("SELECT * FROM clients WHERE archived_at IS NULL"):
            self.result = [
                record
                for record in sorted(self.database.records.values(), key=lambda item: item["name"])
                if not record["archived"]
            ]
        elif statement.startswith("SELECT item, quantity FROM client_purchased_items"):
            self.result = self.database.records[parameters[0]]["purchased"]
        elif statement.startswith("SELECT COALESCE(MAX(CAST(client_id"):
            self.result = {"max_client_id": max(
                (int(record["client_id"]) for record in self.database.records.values()),
                default=0,
            )}
        elif statement.startswith("SELECT id FROM clients WHERE id"):
            record = self.database.records.get(parameters[0])
            self.result = {"id": parameters[0]} if record and not record["archived"] else None
        elif statement.startswith("SELECT id FROM clients LIMIT 1"):
            self.result = next(({"id": client_id} for client_id in self.database.records), None)
        elif statement.startswith("INSERT INTO clients"):
            client_id, public_id, name, company, address, mobile, designation, payment_terms, quotation_count = parameters
            self.database.records[client_id] = {
                "id": client_id,
                "client_id": public_id,
                "name": name,
                "company": company,
                "address": address,
                "mobile": mobile,
                "designation": designation,
                "payment_terms": payment_terms,
                "quotation_count": quotation_count,
                "purchased": [],
                "archived": False,
            }
            self.rowcount = 1
        elif statement.startswith("DELETE FROM client_purchased_items"):
            self.database.records[parameters[0]]["purchased"] = []
        elif statement.startswith("INSERT INTO client_purchased_items"):
            client_id, _, item, quantity = parameters
            self.database.records[client_id]["purchased"].append({"item": item, "quantity": quantity})
        elif statement.startswith("UPDATE clients SET archived_at=CURRENT_TIMESTAMP"):
            record = self.database.records.get(parameters[0])
            if record and not record["archived"]:
                record["archived"] = True
                self.rowcount = 1
        elif statement.startswith("UPDATE clients SET archived_at=NULL"):
            record = self.database.records.get(parameters[0])
            if record and record["archived"]:
                record["archived"] = False
                self.rowcount = 1
        elif statement.startswith("UPDATE clients"):
            public_id, name, company, address, mobile, designation, payment_terms, client_id = parameters
            if client_id in self.database.records:
                self.database.records[client_id].update({
                    "client_id": public_id,
                    "name": name,
                    "company": company,
                    "address": address,
                    "mobile": mobile,
                    "designation": designation,
                    "payment_terms": payment_terms,
                })
                self.rowcount = 1
        elif statement.startswith("SELECT quotation_count FROM clients"):
            record = self.database.records.get(parameters[0])
            self.result = {"quotation_count": record["quotation_count"]} if record else None
        elif statement.startswith("DELETE FROM clients"):
            record = self.database.records.get(parameters[0])
            if record and record["archived"]:
                self.database.records.pop(parameters[0])
                self.rowcount = 1

    def fetchone(self):
        return self.result

    def fetchall(self):
        return self.result or []


class ClientConnection:
    def __init__(self, database):
        self.database = database

    def cursor(self):
        return ClientCursor(self.database)

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass


class ClientApiTests(unittest.TestCase):
    def setUp(self):
        self.original_db_ready = app.app.config["DB_READY"]
        app.app.config["DB_READY"] = True
        self.database = ClientDatabase()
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
            side_effect=lambda: ClientConnection(self.database),
        )
        self.user_patch.start()
        self.connect_patch.start()
        self.addCleanup(self.user_patch.stop)
        self.addCleanup(self.connect_patch.stop)
        self.addCleanup(app.app.config.update, {"DB_READY": self.original_db_ready})

    @staticmethod
    def client_record():
        return {
            "id": "client-1",
            "clientId": "1",
            "name": "Casey Contact",
            "company": "Example Company",
            "address": "123 Example Street",
            "mobile": "0912-345-6789",
            "designation": "Buyer",
            "paymentTerms": "Cash on Delivery",
            "purchased": [{"item": "Paper", "qty": "2 boxes"}],
            "quotations": 3,
        }

    def test_client_crud_persists_full_records(self):
        created = self.client.post("/api/clients", json=self.client_record())
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.get_json()["client"]["purchased"][0]["item"], "Paper")

        listed = self.client.get("/api/clients")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.get_json()["clients"][0]["name"], "Casey Contact")

        updated_record = self.client_record()
        updated_record["address"] = "456 Updated Street"
        updated_record["quotations"] = 0
        updated = self.client.put("/api/clients/client-1", json=updated_record)
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.get_json()["client"]["address"], "456 Updated Street")
        self.assertEqual(updated.get_json()["client"]["quotations"], 3)
        self.assertEqual(self.database.records["client-1"]["quotation_count"], 3)

        deleted = self.client.delete("/api/clients/client-1")
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(self.client.get("/api/clients").get_json()["clients"], [])
        self.assertIn("client-1", self.database.records)

    def test_archived_client_can_be_restored_to_database(self):
        removed = self.client_record()
        created = self.client.post("/api/clients", json=removed)
        self.assertEqual(created.status_code, 201)
        self.assertEqual(self.client.delete("/api/clients/client-1").status_code, 200)

        restored = self.client.post("/api/clients/client-1/restore")
        self.assertEqual(restored.status_code, 200)
        self.assertIn("client-1", self.database.records)
        self.assertEqual(self.database.records["client-1"]["address"], removed["address"])
        self.assertEqual(self.database.records["client-1"]["purchased"][0]["item"], "Paper")
        self.assertEqual(len(self.client.get("/api/clients").get_json()["clients"]), 1)
        self.assertEqual(self.client.delete("/api/clients/client-1").status_code, 200)
        self.assertEqual(self.client.delete("/api/clients/client-1/permanent").status_code, 200)
        self.assertNotIn("client-1", self.database.records)

    def test_invalid_client_is_rejected(self):
        response = self.client.post("/api/clients", json={**self.client_record(), "name": ""})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.database.records, {})

    def test_legacy_import_only_populates_an_empty_database(self):
        imported = self.client.post("/api/clients/import", json={"clients": [self.client_record()]})
        self.assertEqual(imported.status_code, 201)

        duplicate_import = self.client.post("/api/clients/import", json={"clients": [self.client_record()]})
        self.assertEqual(duplicate_import.status_code, 409)

    def test_employee_needs_client_or_quotation_access(self):
        self.user.update({"role": "employee", "access": json.dumps({"inventory": True})})
        self.assertEqual(self.client.get("/api/clients").status_code, 403)
        self.assertEqual(self.client.post("/api/clients", json=self.client_record()).status_code, 403)

        self.user["access"] = json.dumps({"quotation": True})
        self.assertEqual(self.client.post("/api/clients", json=self.client_record()).status_code, 201)


if __name__ == "__main__":
    unittest.main()
