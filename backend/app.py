"""Colorways API (Flask). Start it with:  python app.py   (see README.md)
The website itself (PHP pages) is served by Apache in XAMPP; this is the backend it talks to."""
import os
import re
import sys

from flask import Flask, jsonify, request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from config import Config, validate_runtime_config  # noqa: E402
import db as database  # noqa: E402
from security import ApiError, complete_idempotency  # noqa: E402

LOCAL_ORIGIN = re.compile(r"^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$")


def create_app(overrides=None):
    app = Flask(__name__, static_folder=None)
    app.config.from_object(Config)
    app.config.update(overrides or {})
    app.config["MAX_CONTENT_LENGTH"] = 6 * 1024 * 1024   # product pictures are sent as small data URLs

    validate_runtime_config(app.config)
    database.init_db(app)
    app.teardown_appcontext(database.close_db)

    from routes import archive, auth, bulk, clients, employees, inventory, misc, promotions, quotations, sales
    for module in (auth, employees, clients, inventory, quotations, promotions, bulk, archive, misc, sales):
        app.register_blueprint(module.bp)

    # ---- CORS: the pages (Apache, e.g. http://localhost/<project-folder>) call this API on another port.
    def origin_ok(origin):
        return bool(origin) and (LOCAL_ORIGIN.match(origin) or origin in app.config["CORS_ORIGINS"])

    @app.before_request
    def preflight():
        if request.method == "OPTIONS" and request.path.startswith("/api/"):
            return app.make_response(("", 204))

    @app.after_request
    def finish(response):
        origin = request.headers.get("Origin", "")
        if origin_ok(origin):
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Access-Control-Allow-Headers"] = (
                "Authorization, Content-Type, X-Background, X-Idempotency-Key")
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
            response.headers["Access-Control-Expose-Headers"] = "Content-Disposition"
            response.headers["Vary"] = "Origin"
        if request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
            if "db" in database.g:   # save the request's changes only when it succeeded
                if response.status_code < 400:
                    complete_idempotency(database.g.db, response.status_code, response.get_json(silent=True))
                (database.g.db.commit if response.status_code < 400 else database.g.db.rollback)()
        return response

    # ---- JSON errors
    @app.errorhandler(ApiError)
    def api_error(err):
        return jsonify(error=err.message, **err.extra), err.status

    @app.errorhandler(404)
    def not_found(_):
        return jsonify(error="Not found."), 404

    @app.errorhandler(405)
    def bad_method(_):
        return jsonify(error="That action isn't allowed here."), 405

    @app.errorhandler(413)
    def too_big(_):
        return jsonify(error="That upload is too large."), 413

    @app.errorhandler(Exception)
    def crash(err):
        app.logger.exception(err)
        return jsonify(error="Something went wrong on the server."), 500

    @app.get("/")
    def home():
        return jsonify(app="Colorways API", status="running",
                       note=f"The website is served by Apache (XAMPP): open {app.config['SITE_URL']}/")

    return app


if __name__ == "__main__":
    application = create_app()
    cfg = application.config
    print(f"\nColorways API running at http://{cfg['HOST']}:{cfg['PORT']}  (database: {cfg['DB_ENGINE']})")
    print(f"Open the site at {cfg['SITE_URL']}/  (Apache must be running in XAMPP).\n")
    application.run(host=cfg["HOST"], port=cfg["PORT"], debug=cfg["DEBUG"], use_reloader=False)
