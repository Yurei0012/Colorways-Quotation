"""Email sign-in verification, remembered devices and administrator security setting."""
import os
import re
import sys
import tempfile
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app import create_app
from db import get_db
from routes import auth as auth_routes
from security import MailError, _failures

with tempfile.TemporaryDirectory() as folder:
    app = create_app({
        "DB_ENGINE": "sqlite",
        "SQLITE_PATH": os.path.join(folder, "login-otp.sqlite"),
        "SECRET_KEY": "login-otp-test",
        "MAIL_ENABLED": False,
        "ADMIN_EMAIL": "otp-admin@example.test",
        "ADMIN_PASSWORD": "otp-admin-test-password",
    })
    client = app.test_client()
    failures = []

    def check(label, condition, detail=""):
        print(("PASS " if condition else "FAIL ") + label + ("" if condition else f" -> {detail}"))
        if not condition:
            failures.append(label)

    sent = []

    def capture_mail(to, subject, text, html=None, attachments=None, allow_console=True):
        match = re.search(r"sign-in code is (\d{6})", text)
        if match:
            sent.append({"to": to, "subject": subject, "code": match.group(1)})
        return "sent"

    with patch("routes.auth.send_mail", side_effect=capture_mail), patch("routes.auth.secrets.randbelow", return_value=123456):
        start = client.post("/api/auth/login", json={"account": "Admin", "password": "otp-admin-test-password"})
        challenge = start.get_json()
        check("correct password starts email verification without creating a session",
              start.status_code == 200 and challenge.get("codeRequired") and "token" not in challenge)
        check("code is sent to the account email and masked in the response",
              challenge.get("sentTo") == "o***@example.test" and sent[-1]["to"] == "otp-admin@example.test")

        wrong_code = client.post("/api/auth/login/verify", json={
            "account": "Admin", "code": "000000", "rememberDevice": False,
        })
        check("incorrect code is rejected", wrong_code.status_code == 400 and "token" not in wrong_code.get_json())

        verified = client.post("/api/auth/login/verify", json={
            "account": "Admin", "code": sent[-1]["code"], "rememberDevice": True,
        })
        verified_data = verified.get_json()
        device_token = verified_data.get("trustedDeviceToken", "")
        check("correct code creates a session and trusted device token",
              verified.status_code == 200 and verified_data.get("token") and len(device_token) >= 40)
        with app.app_context():
            saved_device = get_db().one("SELECT token_hash FROM trusted_devices WHERE user_id = %s", (1,))
        check("trusted device token is stored as a hash",
              bool(saved_device) and saved_device["token_hash"] != device_token)

        sent_before_trusted_login = len(sent)
        trusted_login = client.post("/api/auth/login", json={
            "account": "Admin", "password": "otp-admin-test-password", "trustedDevice": device_token,
        })
        check("trusted device skips a new email code for the seven-day window",
              trusted_login.status_code == 200 and trusted_login.get_json().get("token")
              and not trusted_login.get_json().get("codeRequired") and len(sent) == sent_before_trusted_login)

        admin_token = verified_data["token"]
        settings_response = client.get(
            "/api/settings/security",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        check("email code enforcement is enabled by default",
              settings_response.status_code == 200 and settings_response.json["emailLoginOtp"] is True)
        disabled = client.put(
            "/api/settings/security",
            headers={"Authorization": f"Bearer {admin_token}"},
            json={"emailLoginOtp": False},
        )
        direct_login = client.post("/api/auth/login", json={"account": "Admin", "password": "otp-admin-test-password"})
        check("administrator can disable verification and password login then completes",
              disabled.status_code == 200 and disabled.get_json()["emailLoginOtp"] is False
              and direct_login.status_code == 200 and direct_login.get_json().get("token"))

        client.put(
            "/api/settings/security",
            headers={"Authorization": f"Bearer {admin_token}"},
            json={"emailLoginOtp": True},
        )
        auth_routes._code_send_until.clear()
        _failures.pop(("login-code", 1), None)
        with patch("routes.auth.send_mail", side_effect=MailError("smtp down")):
            failed_delivery = client.post("/api/auth/login", json={"account": "Admin", "password": "otp-admin-test-password"})
        check("email delivery failure blocks sign-in without issuing a session",
              failed_delivery.status_code == 502 and "token" not in failed_delivery.get_json())

        denied_setting = client.get("/api/settings/security")
        check("security setting requires an administrator token", denied_setting.status_code == 401)

    print(f"\n{len(failures)} failure(s)")
    sys.exit(1 if failures else 0)
