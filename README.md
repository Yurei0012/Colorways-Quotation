# Colorways Quotation System — PHP + Flask + XAMPP MySQL

```
htdocs/Colorways/
├─ index.html            redirects to the Apache-served sign-in page
├─ login.php  forgot-password.php  change-password.php
├─ employees.php  log.php  archive.php  inventory.php  clients.php
│  quotation.php  savedquotations.php  settings.php            the PHP pages
├─ includes/             PHP framework: layout.php, env.php, partials/*.phtml
├─ php/mailer.php        PHPMailer mail service (Flask calls it)
├─ css/  js/  Images/    (Images/ = your existing folder)
├─ backend/              Python Flask API  (+ .env, schema.sql, tests/)
└─ composer.json         PHPMailer
```

How it fits together: **Apache (XAMPP)** serves the PHP pages → the pages' JavaScript calls the **Flask API** (port 5001)
→ Flask stores everything in **XAMPP's MySQL** (database `colorways`) and, when an e-mail is needed, calls
`php/mailer.php` which sends it with **PHPMailer**.

## One-time setup
1. Keep the project folder under XAMPP's `htdocs`. The folder name and path under `htdocs` can vary;
   `index.html` forwards to `login.php` in the same folder. If you keep it under a different folder name,
   update `backend/.env` with the matching `SITE_URL` and `MAIL_URL` values or let the defaults infer the folder name.
2. Open the **XAMPP Control Panel** and **Start** both **Apache** and **MySQL**.
3. PHPMailer: open a terminal in your project folder (for example `htdocs\Colorways` or `htdocs\Colorways-Quotation-colorways-latest-testing`) and run `composer install`
   (needs [Composer](https://getcomposer.org); it creates the `vendor` folder).
4. Flask: open a terminal in the matching `backend` folder and run
   ```
   pip install -r requirements.txt
   copy .env.example .env
   ```
5. Open `backend\.env`: set `SECRET_KEY` and `MAIL_SECRET` to long random text, and your SMTP login
   (`SMTP_USER` / `SMTP_PASSWORD` — for Gmail use an *App password*). Development can use XAMPP's MySQL defaults
   (user `root`, empty password). No SMTP yet? Put `MAIL_ENABLED=false` for local testing.
6. For production, set `APP_ENV=production`, `DB_ENGINE=mysql`, a dedicated non-root MySQL account with a strong
   password, `MAIL_ENABLED=true`, a unique secret key and mail secret (at least 32 characters each), and
   `ADMIN_ACCOUNT`, `ADMIN_EMAIL`, and a unique `ADMIN_PASSWORD` (at least 12 characters). Administrator bootstrap
   credentials are required only when the database has no administrator; existing administrator credentials are never
   overwritten on restart. Do not use the documented development login in production.
7. Keep populated `backend/.env` files out of version control and outside public hosting. If credentials or secrets
   were ever committed, rotate them; removing the file from tracking does not erase it from Git history.

## Every time
1. XAMPP: Apache + MySQL running.
2. Open a terminal in this project's `backend` folder and run `python app.py`; leave it running. This sales-enabled copy
   uses port 5001 so it does not replace another Colorways API.
3. Open `http://localhost/Colorways/index.html` in a browser.
   VS Code Live Server redirects to that Apache URL because Live Server does not execute PHP.
   Before first startup, configure `ADMIN_ACCOUNT`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in `backend/.env` for a fresh
   installation. Existing administrator accounts keep their current passwords.

## What's new in this version
Landing page · everything moved to PHP · shared smooth sidebar hover · Add Client + full client form (Company ID, TIN,
landline, industry…) · inventory category management · Enlarge quotation table · night-mode quotation module · saved date
with time · unsaved quotation kept in the browser · supplier delete (to Archive) · Download (PDF) in both previews · employee registration beside the
list, e-mailing the username + a temporary password (changed at first sign-in) · admin-set idle sign-out · Pending
default status + Cancelled (admin-only status editing) · approval → send-by-email flow · bell notifications ·
detailed, filterable/sortable activity log with readable PDF exports.

## Notes
* **Two statuses per quotation.** *Status* is automatic: a new quotation is **Pending**; the admin's decision makes it
  **Approved** or **Rejected**; e-mailing it makes it **Sent**; editing it sends it back to Pending. The *delivery status*
  (**Delivered** or **Cancelled**) is set only by the administrator in *Edit Status*, and only once the quotation is approved.
* **Edit lock.** Staff can't edit a quotation once approval is requested or given, once it has been **Sent**, or once it is
  Delivered / Cancelled (the button is disabled and the server refuses it too). A rejected quotation can be edited and
  requested again. The administrator can always edit; that clears the approval and puts the status back to Pending.
* **Approval gate for staff.** Employees can **print, download and e-mail** a quotation only after the administrator
  approves it (the server enforces this). The administrator can always do all three.
* **Low-stock alerts.** The moment an item's stock reaches its alert level (or runs out) every administrator, and every
  employee with Inventory access, gets a bell notification and a message-style pop-up. Each step is announced once; after a
  restock the next drop alerts again. The server also re-checks on every bell refresh, so no item is missed.
* **Zero-stock quotations.** Out-of-stock items remain visible in the product catalogue but cannot be selected, previewed,
  or saved until they are restocked. The API enforces the same rule.
* **Quotation currency.** Workspace prices use the peso symbol; quotation documents use the unambiguous `PHP` prefix for
  compatibility across browser previews and generated PDFs.
* **Sales report** (Inventory page, plus a summary on the Dashboard). A sale is a quotation whose status is **Ordered**;
  Pending, Sent and Cancelled quotations are excluded. The report shows sales totals, units sold, sales by
  item and ordered quotations, supports date filters, and can be downloaded as a PDF. Marking a quotation Ordered
  deducts its linked item quantities from inventory; it is rejected if stock is insufficient. Changing it away from
  Ordered restores those quantities, and the Inventory page and Dashboard show the updated stock.
* Only the administrator can edit a quotation's status. An employee asks for approval; once the admin approves, **Send via
  email** unlocks and asks for the address. The quotation goes out as a PDF attachment. Editing a quotation clears its approval.
* Archive: deleted employees, clients, items, suppliers, quotations and presets wait in the Archive until restored or deleted for good.
* **Concurrency and duplicate protection.** Inventory and quotation edits use record versions to reject stale updates.
  Create requests can use `X-Idempotency-Key` to replay the original response without creating a duplicate record.
  Structured Activity Log entries retain the actor, affected record, previous values, updated values, outcome and request ID.
* **Promotions and bundles.** Administrators can create percentage or fixed-peso discounts and item bundles with manual,
  item/category, minimum-total, or date triggers. The backend validates eligibility and caps combined discounts at 80%.
  Applied promotion snapshots are stored with saved quotations, so later promotion edits or deletion do not change history.
* Tests (no MySQL/PHP needed): `python backend/tests/test_api.py`, `python backend/tests/test_phase2.py`,
  `python backend/tests/test_phase3.py`,
  `python backend/tests/test_item_code_integrity.py`, `python backend/tests/test_mail_and_idle.py`, and
  `python backend/tests/test_low_stock_notifications.py`. Migration and PDF checks are also available under `backend/tests/`.
