import json
import unittest
from unittest.mock import patch

import app


class QuotationDatabase:
    def __init__(self):
        self.records = {}
        self.clients = {
            "client-1": {"quotation_count": 3},
            "client-2": {"quotation_count": 2},
        }


class QuotationCursor:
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
        if statement.startswith("INSERT INTO quotations"):
            quotation_id, _, _, _, _, _, payload = parameters
            self.database.records[quotation_id] = {"data": payload}
            self.rowcount = 1
        elif statement.startswith("SELECT data FROM quotations WHERE id"):
            self.result = self.database.records.get(parameters[0])
        elif statement.startswith("SELECT data FROM quotations ORDER"):
            self.result = list(self.database.records.values())
        elif statement.startswith("UPDATE quotations"):
            quotation_id = parameters[-1]
            if quotation_id in self.database.records:
                self.database.records[quotation_id] = {"data": parameters[-2]}
                self.rowcount = 1
        elif statement.startswith("DELETE FROM quotations"):
            self.rowcount = int(self.database.records.pop(parameters[0], None) is not None)
        elif statement.startswith("UPDATE clients SET quotation_count"):
            change, client_id = parameters
            client = self.database.clients.get(client_id)
            if client:
                client["quotation_count"] = max(client["quotation_count"] + change, 0)
                self.rowcount = 1

    def fetchone(self):
        return self.result

    def fetchall(self):
        return self.result or []


class QuotationConnection:
    def __init__(self, database):
        self.database = database

    def cursor(self):
        return QuotationCursor(self.database)

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass


class QuotationApiTests(unittest.TestCase):
    def setUp(self):
        self.original_db_ready = app.app.config["DB_READY"]
        app.app.config["DB_READY"] = True
        self.database = QuotationDatabase()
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
            side_effect=lambda: QuotationConnection(self.database),
        )
        self.user_patch.start()
        self.connect_patch.start()
        self.addCleanup(self.user_patch.stop)
        self.addCleanup(self.connect_patch.stop)
        self.addCleanup(app.app.config.update, {"DB_READY": self.original_db_ready})

    def quotation(self):
        return {
            "id": "q-test-1",
            "quotationNo": "10001",
            "clientId": "client-1",
            "company": "Test Company",
            "client": "Test Contact",
            "status": "Not Ordered",
            "total": 250,
            "savedDate": "2026-10-24T00:00:00.000Z",
            "items": [{"name": "Paper", "qty": 1, "unitPrice": 250, "amount": 250}],
        }

    def test_quotation_crud_persists_full_records(self):
        created = self.client.post("/api/quotations", json=self.quotation())
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.get_json()["quotation"]["createdBy"], "Test Admin")
        self.assertEqual(self.database.clients["client-1"]["quotation_count"], 4)

        listed = self.client.get("/api/quotations")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.get_json()["quotations"][0]["items"][0]["name"], "Paper")

        updated_payload = self.quotation()
        updated_payload["status"] = "Sent"
        updated_payload["revisionRequest"] = "Update the delivery date."
        updated = self.client.put("/api/quotations/q-test-1", json=updated_payload)
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.get_json()["quotation"]["status"], "Sent")
        self.assertEqual(updated.get_json()["quotation"]["createdBy"], "Test Admin")

        moved_payload = self.quotation()
        moved_payload["clientId"] = "client-2"
        moved = self.client.put("/api/quotations/q-test-1", json=moved_payload)
        self.assertEqual(moved.status_code, 200)
        self.assertEqual(self.database.clients["client-1"]["quotation_count"], 3)
        self.assertEqual(self.database.clients["client-2"]["quotation_count"], 3)

        deleted = self.client.delete("/api/quotations/q-test-1")
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(self.client.get("/api/quotations").get_json()["quotations"], [])
        self.assertEqual(self.database.clients["client-2"]["quotation_count"], 2)

    def test_invalid_quotation_is_rejected(self):
        response = self.client.post("/api/quotations", json={**self.quotation(), "items": []})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.database.records, {})

    def test_employees_need_quotation_access_to_create(self):
        self.user.update({"role": "employee", "access": json.dumps({"saved": True})})
        response = self.client.post("/api/quotations", json=self.quotation())
        self.assertEqual(response.status_code, 403)

        listed = self.client.get("/api/quotations")
        self.assertEqual(listed.status_code, 200)

    def test_saved_only_employee_can_update_status_but_not_quote_contents(self):
        self.database.records["q-test-1"] = {"data": json.dumps(self.quotation())}
        self.user.update({"role": "employee", "access": json.dumps({"saved": True})})

        status_update = self.client.patch(
            "/api/quotations/q-test-1",
            json={"status": "Ordered"},
        )
        self.assertEqual(status_update.status_code, 200)
        self.assertEqual(status_update.get_json()["quotation"]["status"], "Ordered")

        content_update = self.client.put("/api/quotations/q-test-1", json=self.quotation())
        self.assertEqual(content_update.status_code, 403)

    def test_invalid_status_type_is_rejected_without_server_error(self):
        response = self.client.post(
            "/api/quotations",
            json={**self.quotation(), "status": {"unexpected": "value"}},
        )
        self.assertEqual(response.status_code, 400)


if __name__ == "__main__":
    unittest.main()
