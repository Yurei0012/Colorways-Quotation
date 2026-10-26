"""Settings, read from environment variables (or a .env file next to this file)."""
import os
import secrets

try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))
except ImportError:  # python-dotenv is optional
    pass


def _bool(name, default=False):
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


class Config:
    # "mysql" is the real database. "sqlite" exists only so the automated tests can run without a server.
    DB_ENGINE = os.getenv("DB_ENGINE", "mysql").lower()
    MYSQL_HOST = os.getenv("MYSQL_HOST", "127.0.0.1")
    MYSQL_PORT = int(os.getenv("MYSQL_PORT", "3306"))
    MYSQL_USER = os.getenv("MYSQL_USER", "root")
    MYSQL_PASSWORD = os.getenv("MYSQL_PASSWORD", "")
    MYSQL_DATABASE = os.getenv("MYSQL_DATABASE", "colorways")
    SQLITE_PATH = os.getenv("SQLITE_PATH", ":memory:")

    # Signs login tokens and protects the employee-password reveal. CHANGE IT in .env.
    SECRET_KEY = os.getenv("SECRET_KEY", "dev-only-change-me-" + "colorways")
    TOKEN_MAX_AGE = int(os.getenv("TOKEN_MAX_AGE_HOURS", "12")) * 3600

    # The one administrator that is created the first time the server starts.
    ADMIN_ACCOUNT = os.getenv("ADMIN_ACCOUNT", "Admin")
    ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "123456bro")
    ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "imabnome@gmail.com")

    # Extra browser origins allowed to call the API (comma separated). localhost/127.0.0.1 on any port always are.
    CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]

    # Password-reset e-mail. Without SMTP_HOST the code is printed in the server console instead.
    SMTP_HOST = os.getenv("SMTP_HOST", "")
    SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
    SMTP_USER = os.getenv("SMTP_USER", "")
    SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
    SMTP_FROM = os.getenv("SMTP_FROM", "") or os.getenv("SMTP_USER", "")

    HOST = os.getenv("HOST", "127.0.0.1")
    PORT = int(os.getenv("PORT", "5000"))
    DEBUG = _bool("FLASK_DEBUG", False)
