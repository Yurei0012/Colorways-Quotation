"""Old databases kept Delivered / Cancelled in the single status column. Starting the new version must move them
into delivery_status and keep the quotations' approval status. Run:  python tests/test_status_migration.py"""
import os, sys, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import sqlite3
from app import create_app

fails = []
def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {extra}"))
    if not cond: fails.append(name)

path = os.path.join(tempfile.mkdtemp(), "old.db")
cfg = {"DB_ENGINE": "sqlite", "SQLITE_PATH": path, "SECRET_KEY": "t", "MAIL_ENABLED": False}
create_app(cfg)   # builds the current schema

raw = sqlite3.connect(path)
raw.execute("ALTER TABLE quotations DROP COLUMN delivery_status")   # pretend this is the previous version's database
cols = "quotation_no, client, company, contact, payment, total, status, approval_status, quote_date, valid_until, saved_at, updated_at"
rows = [("1", "Delivered", "approved"), ("2", "Cancelled", "none"), ("3", "Ordered", "approved"),
        ("4", "Not Ordered", "none"), ("5", "Sent", "approved"), ("6", "Pending", "requested")]
for no, status, approval in rows:
    raw.execute(f"INSERT INTO quotations ({cols}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                (no, "C", "Co", "", "COD", 100, status, approval, "2026-11-01", "2026-12-01", "2026-11-01 00:00:00", "2026-11-01 00:00:00"))
raw.commit(); raw.close()

create_app(cfg)   # starting the new version migrates in place
raw = sqlite3.connect(path)
got = {r[0]: (r[1], r[2]) for r in raw.execute("SELECT quotation_no, status, delivery_status FROM quotations")}
check("Delivered + approved -> Approved with Delivered", got["1"] == ("Approved", "Delivered"), got["1"])
check("Cancelled + not approved -> Pending with Cancelled", got["2"] == ("Pending", "Cancelled"), got["2"])
check("old Ordered -> Approved", got["3"] == ("Approved", ""), got["3"])
check("old Not Ordered -> Pending", got["4"] == ("Pending", ""), got["4"])
check("Sent stays Sent", got["5"] == ("Sent", ""), got["5"])
check("Pending stays Pending", got["6"] == ("Pending", ""), got["6"])
create_app(cfg)   # a second start changes nothing
raw2 = sqlite3.connect(path)
check("running the migration twice is harmless", {r[0]: (r[1], r[2]) for r in raw2.execute("SELECT quotation_no, status, delivery_status FROM quotations")} == got)
print(f"{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
