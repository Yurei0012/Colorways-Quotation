import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import app
from schema_defaults import DEFAULT_DATABASE_SCHEMA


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
    def test_bundled_schema_matches_database_file(self):
        schema_path = Path(app.DATABASE_SCHEMA)
        self.assertEqual(
            schema_path.read_text(encoding="utf-8"),
            DEFAULT_DATABASE_SCHEMA,
            "Keep the bundled fallback schema synchronized with the database SQL file.",
        )

    def test_missing_schema_file_is_restored_from_bundled_schema(self):
        with TemporaryDirectory() as directory:
            schema_path = Path(directory) / "database" / "colorways-database.sql"
            with patch.object(app, "DATABASE_SCHEMA", schema_path):
                schema = app.read_database_schema()

            self.assertEqual(schema, DEFAULT_DATABASE_SCHEMA)
            self.assertEqual(schema_path.read_text(encoding="utf-8"), DEFAULT_DATABASE_SCHEMA)

    def test_initializer_executes_schema_from_database_folder(self):
        backend_dir = Path(app.__file__).resolve().parent
        schema_path = backend_dir.parent / "database" / "colorways-database.sql"
        self.assertTrue(schema_path.is_file(), "colorways-database.sql should be in Colorways/database")
        schema = [statement.strip() for statement in schema_path.read_text(encoding="utf-8").split(";") if statement.strip()]
        statements = []
        connections = [FakeConnection(statements), FakeConnection(statements)]

        with patch.object(app, "connect", side_effect=connections), patch.object(
            app, "migrate_existing_database"
        ) as migrate:
            app.init_database()

        self.assertEqual(schema, [statement.strip() for statement in statements[1:]])
        self.assertIn("CREATE TABLE IF NOT EXISTS quotations", schema[1])
        self.assertIn("CREATE TABLE IF NOT EXISTS inventory_items", schema[2])
        self.assertIn("CREATE TABLE IF NOT EXISTS inventory_suppliers", schema[3])
        self.assertTrue(app.app.config["DB_READY"])
        migrate.assert_called_once_with(connections[1])


if __name__ == "__main__":
    unittest.main()
