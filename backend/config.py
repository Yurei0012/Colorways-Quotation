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
    MYSQL_PASSWORD = os.getenv("MYSQL_PASSWORD", "")   # XAMPP's MySQL (MariaDB): user root, empty password
    MYSQL_DATABASE = os.getenv("MYSQL_DATABASE", "colorways")
    SQLITE_PATH = os.getenv("SQLITE_PATH", ":memory:")

    # Signs login tokens and protects the employee-password reveal. CHANGE IT in .env.
    SECRET_KEY = os.getenv("SECRET_KEY", "dev-only-change-me-" + "colorways")
    TOKEN_MAX_AGE = int(os.getenv("TOKEN_MAX_AGE_HOURS", "12")) * 3600

    # The one administrator that is created the first time the server starts.
    ADMIN_ACCOUNT = os.getenv("ADMIN_ACCOUNT", "Admin")
    ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "123456bro")
    ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "imabnome@gmail.com")

    # Idle sign-out (minutes) until an admin changes it in Settings. 0 = never.
    DEFAULT_SESSION_TIMEOUT = int(os.getenv("DEFAULT_SESSION_TIMEOUT", "30"))

    # Extra browser origins allowed to call the API (comma separated). localhost/127.0.0.1 on any port always are.
    CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]

    # E-mail is sent by the PHP mailer (PHPMailer, php/mailer.php) running on XAMPP's Apache. Flask calls it over HTTP
    # with this shared secret. MAIL_ENABLED=false prints e-mails in the Flask terminal instead (handy while testing).
    MAIL_ENABLED = _bool("MAIL_ENABLED", True)
    MAIL_URL = os.getenv("MAIL_URL", "http://localhost/Colorways/php/mailer.php")
    MAIL_SECRET = os.getenv("MAIL_SECRET", "change-this-mail-secret")
    # The address people type to open the site; used in the e-mails ("sign in here: ...").
    SITE_URL = os.getenv("SITE_URL", "http://localhost/Colorways").rstrip("/")

    HOST = os.getenv("HOST", "127.0.0.1")
    PORT = int(os.getenv("PORT", "5000"))
    DEBUG = _bool("FLASK_DEBUG", False)
