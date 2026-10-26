import re

from flask import Blueprint, jsonify

from db import get_db, iso, now_str, num
from routes import archive
from security import body, fail, log, require, s, valid_id

bp = Blueprint("clients", __name__, url_prefix="/api")
PHONE_RE = re.compile(r"^[+\d][\d\s\-()]*$")


def _purchased(db):
    """{client_id: [{'item': name, 'qty': '3 ream'}, ...]} built from that client's quotations."""
    rows = db.all(
        "SELECT q.client_id AS cid, i.name AS name, i.uom AS uom, SUM(i.qty) AS qty FROM quotation_items i "
        "JOIN quotations q ON q.id = i.quotation_id WHERE q.client_id IS NOT NULL GROUP BY q.client_id, i.name, i.uom "
        "ORDER BY q.client_id, i.name")
    out = {}
    for r in rows:
        out.setdefault(r["cid"], []).append({"item": r["name"], "qty": f"{int(num(r['qty']))} {r['uom']}".strip()})
    return out


def serialize_all(db):
    counts = {r["client_id"]: r["n"] for r in db.all(
        "SELECT client_id, COUNT(*) AS n FROM quotations WHERE client_id IS NOT NULL GROUP BY client_id")}
    purchased = _purchased(db)
    out = []
    for r in db.all("SELECT * FROM clients ORDER BY id"):
        out.append({
            "id": str(r["id"]), "clientId": str(r["id"]), "name": r["name"], "company": r["company"], "address": r["address"],
            "mobile": r["mobile"], "designation": r["designation"], "paymentTerms": r["payment_terms"],
            "purchased": purchased.get(r["id"], []), "quotations": int(counts.get(r["id"], 0)), "createdAt": iso(r["created_at"]),
        })
    return out


def _one(db, client_id):
    for c in serialize_all(db):
        if c["id"] == str(client_id):
            return c


def _clean(data):
    v = {"name": s(data, "name", 120, True, "the client's name"), "company": s(data, "company", 160, True, "the company name"),
         "address": s(data, "address", 500, True, "an address"), "mobile": s(data, "mobile", 40),
         "designation": s(data, "designation", 100), "payment_terms": s(data, "paymentTerms", 100)}
    if v["mobile"] and (not PHONE_RE.match(v["mobile"]) or len(re.sub(r"\D", "", v["mobile"])) < 7):
        fail("Use digits only for the mobile number, e.g. 0912-345-6789.")
    return v


@bp.get("/clients")
@require("clients", "quotation")
def list_clients():
    return jsonify(clients=serialize_all(get_db()))


@bp.post("/clients")
@require("clients", "quotation")
def create():
    db, v = get_db(), _clean(body())
    if db.one("SELECT id FROM clients WHERE LOWER(name) = %s AND LOWER(company) = %s", (v["name"].lower(), v["company"].lower())):
        fail("A client with this contact name and company already exists.", 409)
    stamp = now_str()
    new_id = db.run("INSERT INTO clients (name, company, address, mobile, designation, payment_terms, created_at, updated_at) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
                    (v["name"], v["company"], v["address"], v["mobile"], v["designation"], v["payment_terms"], stamp, stamp))
    log("Added Client", "Clients", f"Added the client {v['name']} ({v['company']}).")
    return jsonify(client=_one(db, new_id)), 201


@bp.put("/clients/<client_id>")
@require("clients", "quotation")
def update(client_id):
    db, cid = get_db(), valid_id(client_id)
    if not db.one("SELECT id FROM clients WHERE id = %s", (cid,)):
        fail("That client no longer exists.", 404)
    v = _clean(body())
    if db.one("SELECT id FROM clients WHERE LOWER(name) = %s AND LOWER(company) = %s AND id <> %s",
              (v["name"].lower(), v["company"].lower(), cid)):
        fail("A client with this contact name and company already exists.", 409)
    db.run("UPDATE clients SET name=%s, company=%s, address=%s, mobile=%s, designation=%s, payment_terms=%s, updated_at=%s WHERE id=%s",
           (v["name"], v["company"], v["address"], v["mobile"], v["designation"], v["payment_terms"], now_str(), cid))
    log("Edited Client", "Clients", f"Updated the details for {v['name']}.")
    return jsonify(client=_one(db, cid))


@bp.delete("/clients/<client_id>")
@require("clients")
def delete(client_id):
    db, cid = get_db(), valid_id(client_id)
    row = db.one("SELECT * FROM clients WHERE id = %s", (cid,))
    if not row:
        fail("That client no longer exists.", 404)
    archive.add("client", cid, row["name"], row["company"], row)
    db.run("DELETE FROM clients WHERE id = %s", (cid,))
    log("Deleted Client", "Clients", f"Moved the client {row['name']} ({row['company']}) to the Archive.")
    return jsonify(ok=True)


def restore(db, p):
    cols = ["id", "name", "company", "address", "mobile", "designation", "payment_terms", "created_at", "updated_at"]
    if db.one("SELECT id FROM clients WHERE id = %s", (p["id"],)):
        cols.remove("id")
    db.run(f"INSERT INTO clients ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))})", [p[c] for c in cols])
