"""Verify legacy quotation status normalization on database initialization."""
import os
import sqlite3
import sys
import tempfile
from contextlib import closing

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app import create_app

fails = []


def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {extra}"))
    if not cond:
        fails.append(name)


with tempfile.TemporaryDirectory() as temp_dir:
    path = os.path.join(temp_dir, "status-migration.sqlite")
    cfg = {"DB_ENGINE": "sqlite", "SQLITE_PATH": path, "SECRET_KEY": "t", "MAIL_ENABLED": False,
           "ADMIN_PASSWORD": "test-only-admin-password"}
    create_app(cfg)

    rows = [
        ("1", "Not Ordered", "approved"),
        ("2", "Ordered", "requested"),
        ("3", "Sent", "approved"),
        ("4", "Cancelled", "rejected"),
        ("5", "Pending", "requested"),
    ]
    with closing(sqlite3.connect(path)) as raw:
        raw.executemany(
            "INSERT INTO quotations (quotation_no, client, company, contact, payment, total, status, "
            "approval_status, quote_date, valid_until, saved_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                (no, "C", "Co", "", "COD", 100, status, approval,
                 "2026-11-01", "2026-12-01", "2026-11-01 00:00:00", "2026-11-01 00:00:00")
                for no, status, approval in rows
            ],
        )
        raw.commit()

    expected = {
        "1": ("Pending", "approved"),
        "2": ("Ordered", "requested"),
        "3": ("Sent", "approved"),
        "4": ("Cancelled", "rejected"),
        "5": ("Pending", "requested"),
    }

    create_app(cfg)
    with closing(sqlite3.connect(path)) as raw:
        got = {row[0]: (row[1], row[2]) for row in raw.execute(
            "SELECT quotation_no, status, approval_status FROM quotations"
        )}
    check("legacy Not Ordered becomes Pending and approval is preserved",
          got.get("1") == expected["1"], got.get("1"))
    check("Ordered, Sent, and Cancelled remain unchanged",
          all(got.get(no) == expected[no] for no in ("2", "3", "4")),
          {no: got.get(no) for no in ("2", "3", "4")})
    check("Pending remains Pending and approval is preserved",
          got.get("5") == expected["5"], got.get("5"))

    create_app(cfg)
    with closing(sqlite3.connect(path)) as raw:
        got_after_second_start = {row[0]: (row[1], row[2]) for row in raw.execute(
            "SELECT quotation_no, status, approval_status FROM quotations"
        )}
    check("running database initialization twice is harmless", got_after_second_start == got,
          got_after_second_start)

print(f"{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
