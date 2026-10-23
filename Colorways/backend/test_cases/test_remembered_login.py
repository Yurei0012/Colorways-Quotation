import json
import unittest
from unittest.mock import patch

import app
from werkzeug.security import generate_password_hash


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


class RememberMeTests(unittest.TestCase):
    def setUp(self):
        self.original_db_ready = app.app.config["DB_READY"]
        app.app.config["DB_READY"] = True
        self.user = {
            "id": "test-user-id",
            "name": "Test Admin",
            "email": "admin@example.com",
            "password_hash": generate_password_hash("correct-password"),
            "role": "admin",
            "access": json.dumps({}),
        }

    def tearDown(self):
        app.app.config["DB_READY"] = self.original_db_ready

    def test_unchecked_remember_me_uses_a_browser_session_cookie(self):
        with patch.object(app, "connect", return_value=FakeConnection(self.user)):
            response = app.app.test_client().post(
                "/api/auth/login",
                json={"account": "admin@example.com", "password": "correct-password", "rememberMe": False},
            )

        self.assertEqual(response.status_code, 200)
        cookie = response.headers.get("Set-Cookie", "")
        self.assertNotIn("Expires=", cookie)

    def test_remembered_login_restores_session_in_a_new_browser_client(self):
        with patch.object(app, "connect", return_value=FakeConnection(self.user)):
            login_client = app.app.test_client()
            response = login_client.post(
                "/api/auth/login",
                json={"account": "admin@example.com", "password": "correct-password", "rememberMe": True},
            )
            saved_cookie = login_client.get_cookie("session")
            self.assertIsNotNone(saved_cookie)

            reopened_client = app.app.test_client()
            reopened_client.set_cookie("session", saved_cookie.value)
            restored = reopened_client.get("/api/auth/session")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(restored.status_code, 200)
        self.assertEqual(restored.get_json()["user"]["id"], self.user["id"])

    def test_checked_remember_me_sets_a_persistent_cookie(self):
        with patch.object(app, "connect", return_value=FakeConnection(self.user)):
            response = app.app.test_client().post(
                "/api/auth/login",
                json={"account": "admin@example.com", "password": "correct-password", "rememberMe": True},
            )

        self.assertEqual(response.status_code, 200)
        cookie = response.headers.get("Set-Cookie", "")
        self.assertIn("Expires=", cookie)


if __name__ == "__main__":
    unittest.main()
