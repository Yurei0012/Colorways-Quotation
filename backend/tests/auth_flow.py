from unittest.mock import patch


def call_with_login(client, method, path, token=None, headers=None, **kwargs):
    headers = dict(headers or {})
    if token:
        headers["Authorization"] = f"Bearer {token}"
    url = "/api" + path

    if method.lower() == "post" and path.rstrip("/") == "/auth/login":
        from routes import auth as auth_routes
        from security import _failures

        payload = kwargs.get("json") or {}
        with client.application.app_context():
            user = auth_routes._find_user(str(payload.get("account") or ""))
            if user:
                _failures.pop(("login-code", user["id"]), None)
                auth_routes._code_send_until.pop(("login-code-send", user["id"]), None)
        with patch("routes.auth.send_mail", return_value="sent"), patch("routes.auth.secrets.randbelow", return_value=123456):
            response = getattr(client, method.lower())(url, headers=headers, **kwargs)
        data = response.get_json(silent=True) or {}
        if response.status_code == 200 and data.get("codeRequired"):
            response = client.post(
                "/api/auth/login/verify",
                headers=headers,
                json={"account": payload.get("account", ""), "code": "123456"},
            )
        return response.status_code, response.get_json(silent=True) or {}

    response = getattr(client, method.lower())(url, headers=headers, **kwargs)
    return response.status_code, response.get_json(silent=True) or {}
