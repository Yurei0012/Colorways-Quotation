import json
import re

from flask import Blueprint, jsonify

from db import get_db, insert_row, iso, now_str, num
from routes import archive
from security import actor_name, begin_idempotency, body, fail, log, notify, person_name, require, s, valid_id

bp = Blueprint("clients", __name__, url_prefix="/api")
PHONE_RE = re.compile(r"^[+(\d][\d\s\-()]*$")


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
            "id": str(r["id"]), "companyCode": r["company_code"] or f"CMP-{r['id']:04d}", "clientId": str(r["id"]),
            "name": r["name"], "company": r["company"], "tinNumber": r["tin_number"], "address": r["address"],
            "mobile": r["mobile"], "landline": r["landline"], "designation": r["designation"], "industry": r["industry"],
            "paymentTerms": r["payment_terms"], "purchased": purchased.get(r["id"], []),
            "quotations": int(counts.get(r["id"], 0)), "createdAt": iso(r["created_at"]),
        })
    return out


def _one(db, client_id):
    for c in serialize_all(db):
        if c["id"] == str(client_id):
            return c


def company_code(db, company):
    """Everybody at the same company shares one Company ID (CMP-0001, CMP-0002 ...)."""
    row = db.one("SELECT company_code FROM clients WHERE LOWER(company) = %s AND company_code <> %s", (company.lower(), ""))
    if row:
        return row["company_code"]
    top = 0
    for r in db.all("SELECT company_code FROM clients WHERE company_code LIKE %s", ("CMP-%",)):
        try:
            top = max(top, int(r["company_code"][4:]))
        except ValueError:
            pass
    for r in db.all("SELECT payload FROM archive WHERE entity_type = %s", ("client",)):   # never reuse a code still in the archive
        try:
            top = max(top, int(json.loads(r["payload"]).get("company_code", "CMP-0")[4:]))
        except (ValueError, TypeError):
            pass
    return f"CMP-{top + 1:04d}"


def _phone(value, label):
    if value and (not PHONE_RE.match(value) or len(re.sub(r"\D", "", value)) < 7):
        fail(f"Use digits only for the {label}, e.g. 0912-345-6789.")


def _clean(data):
    v = {"name": person_name(data, "name", 120, "the contact person's name"), "company": s(data, "company", 160, True, "the company name"),
         "tin_number": s(data, "tinNumber", 40), "address": s(data, "address", 500, True, "an address"),
         "mobile": s(data, "mobile", 40), "landline": s(data, "landline", 40), "designation": s(data, "designation", 100),
         "industry": s(data, "industry", 100), "payment_terms": s(data, "paymentTerms", 100)}
    if v["tin_number"] and not re.match(r"^[\d][\d\- ]{5,38}$", v["tin_number"]):
        fail("Use digits and dashes for the TIN, e.g. 123-456-789-000.")
    _phone(v["mobile"], "mobile number")
    _phone(v["landline"], "landline number")
    return v


COLS = ["name", "company", "tin_number", "address", "mobile", "landline", "designation", "industry", "payment_terms"]


@bp.get("/clients")
@require("clients", "quotation")
def list_clients():
    return jsonify(clients=serialize_all(get_db()))


@bp.post("/clients")
@require("clients", "quotation")
def create():
    db, data = get_db(), body()
    replay = begin_idempotency(db, data)
    if replay:
        return jsonify(replay["body"]), replay["status"]
    v = _clean(data)
    if db.one("SELECT id FROM clients WHERE LOWER(name) = %s AND LOWER(company) = %s", (v["name"].lower(), v["company"].lower())):
        fail("A client with this contact person and company already exists.", 409)
    stamp = now_str()
    new_id = db.run(f"INSERT INTO clients ({', '.join(COLS)}, company_code, created_at, updated_at) "
                    f"VALUES ({', '.join(['%s'] * len(COLS))}, %s, %s, %s)",
                    [v[c] for c in COLS] + [company_code(db, v["company"]), stamp, stamp])
    log("Added Client", "Clients", f"Added {v['name']} ({v['company']}).\nCompany ID: {_one(db, new_id)['companyCode']}\n"
        f"TIN: {v['tin_number'] or '—'}\nIndustry: {v['industry'] or '—'}\nPayment terms: {v['payment_terms'] or '—'}",
        affected_type="client", affected_id=new_id, updated=v)
    notify("client", f"Client added: {v['company']}", f"{actor_name()} added {v['name']} as a client.", "clients.php",
           target_type="client", target_id=new_id)
    return jsonify(client=_one(db, new_id)), 201


@bp.put("/clients/<client_id>")
@require("clients", "quotation")
def update(client_id):
    db, cid = get_db(), valid_id(client_id)
    old = db.one("SELECT * FROM clients WHERE id = %s", (cid,))
    if not old:
        fail("That client no longer exists.", 404)
    v = _clean(body())
    if db.one("SELECT id FROM clients WHERE LOWER(name) = %s AND LOWER(company) = %s AND id <> %s",
              (v["name"].lower(), v["company"].lower(), cid)):
        fail("A client with this contact person and company already exists.", 409)
    code = old["company_code"] if old["company"].lower() == v["company"].lower() and old["company_code"] else company_code(db, v["company"])
    db.run(f"UPDATE clients SET {', '.join(c + ' = %s' for c in COLS)}, company_code = %s, updated_at = %s WHERE id = %s",
           [v[c] for c in COLS] + [code, now_str(), cid])
    changed = [f"{c}: “{old[c]}” → “{v[c]}”" for c in COLS if (old[c] or "") != v[c]]
    log("Edited Client", "Clients", f"Updated {v['name']} ({v['company']}).\n" + ("\n".join(changed) or "No field changed."),
        affected_type="client", affected_id=cid,
        previous={key: old[key] for key in COLS}, updated=v)
    if changed:
        notify("client", f"Client updated: {v['company']}", f"{actor_name()} updated {v['name']}'s details.", "clients.php",
               target_type="client", target_id=cid)
    return jsonify(client=_one(db, cid))


@bp.delete("/clients/<client_id>")
@require("clients")
def delete(client_id):
    db, cid = get_db(), valid_id(client_id)
    row = db.one("SELECT * FROM clients WHERE id = %s", (cid,))
    if not row:
        fail("That client no longer exists.", 404)
    archive_id = archive.add("client", cid, row["name"], row["company"], row)
    db.run("DELETE FROM clients WHERE id = %s", (cid,))
    log("Deleted Client", "Clients", f"Moved the client {row['name']} ({row['company']}) to the Archive.")
    notify("client", f"Client archived: {row['company']}", f"{actor_name()} moved {row['name']} to the Archive.", "archive.php",
           target_type="archive", target_id=archive_id)
    return jsonify(ok=True)


def restore(db, p):
    insert_row(db, "clients", p, ["id", "company_code"] + COLS + ["created_at", "updated_at"])