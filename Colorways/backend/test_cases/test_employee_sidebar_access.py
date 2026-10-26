import json
import unittest
from unittest.mock import patch

import app


class FakeCursor:
    def __init__(self, user):
        self.user = user

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def execute(self, *_args):
        pass

    def fetchone(self):
        return self.user


class FakeConnection:
    def __init__(self, user):
        self.user = user

    def cursor(self):
        return FakeCursor(self.user)

    def close(self):
        pass


class RecordingCursor:
    def __init__(self, record):
        self.record = record
        self.rowcount = 1

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def execute(self, statement, parameters):
        self.record["statement"] = statement
        self.record["parameters"] = parameters


class RecordingConnection:
    def __init__(self, record):
        self.record = record

    def cursor(self):
        return RecordingCursor(self.record)

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass


class EmployeeAccessTests(unittest.TestCase):
    def test_unchecked_workspace_is_saved_as_revoked_access(self):
        original_db_ready = app.app.config["DB_READY"]
        app.app.config["DB_READY"] = True
        admin = {
            "id": "admin-id",
            "name": "Example Admin",
            "email": "admin@example.com",
            "role": "admin",
            "access": json.dumps({}),
        }
        record = {}
        client = app.app.test_client()

        try:
            with client.session_transaction() as session:
                session["user_id"] = admin["id"]
            connections = [FakeConnection(admin), RecordingConnection(record)]
            with patch.object(app, "connect", side_effect=connections):
                response = client.patch(
                    "/api/employees/employee-id/access",
                    json={"access": {"quotation": False, "inventory": True}},
                )
        finally:
            app.app.config["DB_READY"] = original_db_ready

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.get_json()["access"]["quotation"])
        self.assertTrue(response.get_json()["access"]["inventory"])
        saved_access = dict(zip(app.ACCESS_KEYS, record["parameters"][:5]))
        self.assertFalse(saved_access["quotation"])
        self.assertTrue(saved_access["inventory"])
        self.assertIn("can_quotation", record["statement"])
        response.close()

    def test_employee_page_injects_the_active_account_and_employee_role(self):
        original_db_ready = app.app.config["DB_READY"]
        app.app.config["DB_READY"] = True
        employee = {
            "id": "employee-id",
            "name": "Example Employee",
            "email": "ezkills3451@gmail.com",
            "role": "employee",
            "access": json.dumps({"quotation": True}),
        }
        client = app.app.test_client()

        try:
            with client.session_transaction() as session:
                session["user_id"] = employee["id"]
            with patch.object(app, "connect", return_value=FakeConnection(employee)):
                response = client.get("/quotation.html")
        finally:
            app.app.config["DB_READY"] = original_db_ready

        self.assertEqual(response.status_code, 200)
        self.assertIn(b"ezkills3451@gmail.com", response.data)
        self.assertIn(b'"role": "employee"', response.data)
        response.close()

    def test_employee_cannot_open_admin_employees_page(self):
        original_db_ready = app.app.config["DB_READY"]
        app.app.config["DB_READY"] = True
        employee = {
            "id": "employee-id",
            "name": "Example Employee",
            "email": "ezkills3451@gmail.com",
            "role": "employee",
            "access": json.dumps({"quotation": True}),
        }
        client = app.app.test_client()

        try:
            with client.session_transaction() as session:
                session["user_id"] = employee["id"]
            with patch.object(app, "connect", return_value=FakeConnection(employee)):
                response = client.get("/employees.html")
        finally:
            app.app.config["DB_READY"] = original_db_ready

        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/quotation.html")
        response.close()


if __name__ == "__main__":
    unittest.main()
