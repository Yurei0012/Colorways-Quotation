import unittest
from pathlib import Path
from unittest.mock import patch

import app


class FakeCursor:
    def __init__(self, statements):
        self.statements = statements

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def execute(self, statement, _parameters=None):
        self.statements.append(statement)


class FakeConnection:
    def __init__(self, statements):
        self.statements = statements

    def cursor(self):
        return FakeCursor(self.statements)

    def commit(self):
        pass

    def close(self):
        pass


class DatabaseSetupTests(unittest.TestCase):
    def test_initializer_executes_schema_from_database_folder(self):
        backend_dir = Path(app.__file__).resolve().parent
        schema_path = backend_dir.parent / "database" / "colorways-database.sql"
        self.assertTrue(schema_path.is_file(), "colorways-database.sql should be in Colorways/database")
        schema = [statement.strip() for statement in schema_path.read_text(encoding="utf-8").split(";") if statement.strip()]
        statements = []
        connections = [FakeConnection(statements), FakeConnection(statements)]

        with patch.object(app, "connect", side_effect=connections), patch.object(
            app, "migrate_legacy_json_columns"
        ):
            app.init_database()

        self.assertEqual(schema, [statement.strip() for statement in statements[1:]])
        self.assertIn("CREATE TABLE IF NOT EXISTS quotations", schema[1])
        self.assertIn("CREATE TABLE IF NOT EXISTS quotation_items", schema[2])
        self.assertIn("CREATE TABLE IF NOT EXISTS inventory_items", schema[3])
        self.assertIn("CREATE TABLE IF NOT EXISTS client_purchased_items", schema[6])
        schema_text = "\n".join(schema)
        self.assertNotIn(" JSON ", schema_text)
        self.assertNotIn(" data JSON", schema_text)
        self.assertNotIn(" access JSON", schema_text)
        self.assertIn("image LONGTEXT NOT NULL", schema_text)
        self.assertTrue(app.app.config["DB_READY"])

    def test_sql_export_includes_relational_child_tables(self):
        class ExportCursor:
            description = [("id",)]

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def execute(self, statement, _parameters=None):
                self.table = statement.rsplit("`", 2)[1]

            def fetchall(self):
                return [{"id": f"{self.table}-row"}]

        class ExportConnection:
            def cursor(self):
                return ExportCursor()

            def close(self):
                pass

        original_db_ready = app.app.config["DB_READY"]
        app.app.config["DB_READY"] = True
        try:
            with patch.object(app, "current_user", return_value={"role": "admin"}), patch.object(
                app, "connect", return_value=ExportConnection()
            ):
                response = app.app.test_client().get("/api/admin/database/export")
        finally:
            app.app.config["DB_READY"] = original_db_ready

        self.assertEqual(response.status_code, 200)
        content = response.get_data(as_text=True)
        schema_start = content.index("CREATE TABLE IF NOT EXISTS users")
        self.assertLess(content.index("DROP TABLE IF EXISTS `client_purchased_items`"), schema_start)
        self.assertIn("CREATE DATABASE IF NOT EXISTS", content)
        self.assertIn("USE `colorways_quotation`;", content)
        previous_insert = content.index("CREATE TABLE IF NOT EXISTS client_purchased_items")
        for table in app.DATABASE_TABLES:
            next_insert = content.index(f"INSERT INTO `{table}`", previous_insert)
            self.assertGreater(next_insert, previous_insert)
            self.assertIn(f"'{table}-row'", content[next_insert:])
            previous_insert = next_insert
        response.close()


if __name__ == "__main__":
    unittest.main()
