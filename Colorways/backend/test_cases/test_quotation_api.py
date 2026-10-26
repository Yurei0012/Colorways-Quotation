import json
import unittest
from unittest.mock import patch

import app


class QuotationDatabase:
    def __init__(self):
        self.records = {}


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
            (
                quotation_id, quotation_no, user_id, company, status, total, client_id, client_name,
                contact, address, mobile, designation, payment_terms, quotation_date, valid_until,
                saved_date, created_by, wholesale, revision_request,
            ) = parameters
            self.database.records[quotation_id] = {
                "id": quotation_id, "quotation_no": quotation_no, "created_by_user_id": user_id,
                "company": company, "status": status, "total": total, "client_id": client_id,
                "client_name": client_name, "contact": contact, "address": address, "mobile": mobile,
                "designation": designation, "payment_terms": payment_terms,
                "quotation_date": quotation_date, "valid_until": valid_until, "saved_date": saved_date,
                "created_by": created_by, "wholesale": wholesale, "revision_request": revision_request,
                "items": [],
            }
            self.rowcount = 1
        elif statement.startswith("SELECT * FROM quotations WHERE id"):
            self.result = self.database.records.get(parameters[0])
        elif statement.startswith("SELECT * FROM quotations ORDER"):
            self.result = list(self.database.records.values())
        elif statement.startswith("SELECT created_by FROM quotations"):
            record = self.database.records.get(parameters[0])
            self.result = {"created_by": record["created_by"]} if record else None
        elif statement.startswith("SELECT item_id, name, brand"):
            self.result = self.database.records[parameters[0]]["items"]
        elif statement.startswith("DELETE FROM quotation_items"):
            self.database.records[parameters[0]]["items"] = []
        elif statement.startswith("INSERT INTO quotation_items"):
            quotation_id, _, item_id, name, brand, uom, description, quantity, unit_price, amount = parameters
            self.database.records[quotation_id]["items"].append({
                "item_id": item_id, "name": name, "brand": brand, "uom": uom,
                "description": description, "quantity": quantity,
                "unit_price": unit_price, "amount": amount,
            })
        elif statement.startswith("UPDATE quotations SET status"):
            status, revision_request, quotation_id = parameters
            record = self.database.records.get(quotation_id)
            if record:
                record.update({"status": status, "revision_request": revision_request})
                self.rowcount = 1
        elif statement.startswith("UPDATE quotations"):
            (
                quotation_no, company, status, total, client_id, client_name, contact,
                address, mobile, designation, payment_terms, quotation_date, valid_until,
                saved_date, created_by, wholesale, revision_request, quotation_id,
            ) = parameters
            if quotation_id in self.database.records:
                record = self.database.records[quotation_id]
                record.update({
                    "quotation_no": quotation_no, "company": company, "status": status, "total": total,
                    "client_id": client_id, "client_name": client_name, "contact": contact, "address": address,
                    "mobile": mobile, "designation": designation, "payment_terms": payment_terms,
                    "quotation_date": quotation_date, "valid_until": valid_until, "saved_date": saved_date,
                    "created_by": created_by, "wholesale": wholesale, "revision_request": revision_request,
                })
                self.rowcount = 1
        elif statement.startswith("DELETE FROM quotations"):
            self.rowcount = int(self.database.records.pop(parameters[0], None) is not None)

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

        deleted = self.client.delete("/api/quotations/q-test-1")
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(self.client.get("/api/quotations").get_json()["quotations"], [])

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
        quotation = self.quotation()
        self.database.records["q-test-1"] = {
            "id": quotation["id"], "quotation_no": quotation["quotationNo"],
            "created_by_user_id": self.user["id"], "company": quotation["company"],
            "status": quotation["status"], "total": quotation["total"], "client_id": "",
            "client_name": quotation["client"], "contact": "", "address": "", "mobile": "",
            "designation": "", "payment_terms": "", "quotation_date": "", "valid_until": "",
            "saved_date": quotation["savedDate"], "created_by": "Test Admin", "wholesale": False,
            "revision_request": "", "items": [{
                "item_id": "", "name": "Paper", "brand": "", "uom": "",
                "description": "", "quantity": 1, "unit_price": 250, "amount": 250,
            }],
        }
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
