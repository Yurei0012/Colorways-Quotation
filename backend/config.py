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


def _default_site_url():
    return "http://localhost/Colorways-Quotation-security-updates-and-polishing"


DEVELOPMENT_SECRET_KEY = "dev-only-change-me-colorways"
DEVELOPMENT_MAIL_SECRET = "change-this-mail-secret"


def is_production(config):
    return str(config.get("APP_ENV", "development")).strip().lower() in ("prod", "production")


def validate_runtime_config(config):
    if not is_production(config):
        return

    secret_key = str(config.get("SECRET_KEY") or "")
    if len(secret_key) < 32 or secret_key == DEVELOPMENT_SECRET_KEY:
        raise RuntimeError("Production requires a configured SECRET_KEY of at least 32 characters.")
    if config.get("DB_ENGINE") != "mysql":
        raise RuntimeError("Production requires DB_ENGINE=mysql.")
    if (not config.get("MYSQL_HOST") or not config.get("MYSQL_DATABASE")
            or not config.get("MYSQL_USER") or config["MYSQL_USER"].lower() == "root"
            or len(str(config.get("MYSQL_PASSWORD") or "")) < 16):
        raise RuntimeError("Production requires a dedicated MySQL user and a password of at least 16 characters.")
    mail_secret = str(config.get("MAIL_SECRET") or "")
    if len(mail_secret) < 32 or mail_secret == DEVELOPMENT_MAIL_SECRET:
        raise RuntimeError("Production requires a configured MAIL_SECRET of at least 32 characters.")
    if not config.get("MAIL_ENABLED"):
        raise RuntimeError("Production requires MAIL_ENABLED=true.")


def validate_initial_admin(config):
    password = str(config.get("ADMIN_PASSWORD") or "").strip()
    if not password or password.upper().startswith("REPLACE_ME"):
        raise RuntimeError("Set ADMIN_PASSWORD to a non-placeholder value before creating the first administrator.")
    if not is_production(config):
        return
    if not config.get("ADMIN_CREDENTIALS_CONFIGURED") or len(password) < 12:
        raise RuntimeError(
            "Set ADMIN_ACCOUNT, ADMIN_EMAIL, and a unique ADMIN_PASSWORD of at least 12 characters "
            "before creating the first production administrator.")


class Config:
    # "mysql" is the real database. "sqlite" exists only so the automated tests can run without a server.
    DB_ENGINE = os.getenv("DB_ENGINE", "mysql").lower()
    MYSQL_HOST = os.getenv("MYSQL_HOST", "127.0.0.1")
    MYSQL_PORT = int(os.getenv("MYSQL_PORT", "3306"))
    MYSQL_USER = os.getenv("MYSQL_USER", "root")
    MYSQL_PASSWORD = os.getenv("MYSQL_PASSWORD", "")   # XAMPP's MySQL (MariaDB): user root, empty password
    MYSQL_DATABASE = os.getenv("MYSQL_DATABASE", "colorways")
    SQLITE_PATH = os.getenv("SQLITE_PATH", ":memory:")

    # Development fallback only; production startup rejects it.
    SECRET_KEY = os.getenv("SECRET_KEY", DEVELOPMENT_SECRET_KEY)
    TOKEN_MAX_AGE = int(os.getenv("TOKEN_MAX_AGE_HOURS", "12")) * 3600

    # The one administrator that is created the first time the server starts.
    ADMIN_ACCOUNT = os.getenv("ADMIN_ACCOUNT", "Admin")
    ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "")
    ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "imabnome@gmail.com")
    ADMIN_CREDENTIALS_CONFIGURED = all(os.getenv(name, "").strip() for name in
                                       ("ADMIN_ACCOUNT", "ADMIN_EMAIL", "ADMIN_PASSWORD"))

    # Idle sign-out (minutes) until an admin changes it in Settings. 0 = never.
    DEFAULT_SESSION_TIMEOUT = int(os.getenv("DEFAULT_SESSION_TIMEOUT", "30"))

    # Extra browser origins allowed to call the API (comma separated). localhost/127.0.0.1 on any port always are.
    CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]

    # E-mail is sent by the PHP mailer (PHPMailer, php/mailer.php) running on XAMPP's Apache. Flask calls it over HTTP
    # with this shared secret. MAIL_ENABLED=false prints e-mails in the Flask terminal instead (handy while testing).
    MAIL_ENABLED = _bool("MAIL_ENABLED", True)
    SITE_URL = (os.getenv("SITE_URL") or _default_site_url()).rstrip("/")
    MAIL_URL = (os.getenv("MAIL_URL") or f"{SITE_URL}/php/mailer.php").rstrip("/")
    MAIL_SECRET = os.getenv("MAIL_SECRET", DEVELOPMENT_MAIL_SECRET)

    HOST = os.getenv("HOST", "127.0.0.1")
    PORT = int(os.getenv("PORT", "5001"))
    DEBUG = _bool("FLASK_DEBUG", False)
    APP_ENV = os.getenv("APP_ENV", os.getenv("FLASK_ENV", "development")).strip().lower()
