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

How it fits together: **Apache (XAMPP)** serves the PHP pages → the pages' JavaScript calls the **Flask API** (port 5000)
→ Flask stores everything in **XAMPP's MySQL** (database `colorways`) and, when an e-mail is needed, calls
`php/mailer.php` which sends it with **PHPMailer**.

## One-time setup
1. Keep the `Colorways` folder under XAMPP's `htdocs`. The folder name and path under `htdocs` can vary;
   `index.html` forwards to `login.php` in the same folder.
2. Open the **XAMPP Control Panel** and **Start** both **Apache** and **MySQL**.
3. PHPMailer: open a terminal in `htdocs\Colorways` (or your chosen folder) and run `composer install`
   (needs [Composer](https://getcomposer.org); it creates the `vendor` folder).
4. Flask: open a terminal in `htdocs\Colorways\backend` (or the matching `backend` folder) and run
   ```
   pip install -r requirements.txt
   copy .env.example .env
   ```
5. Open `backend\.env`: set `SECRET_KEY` and `MAIL_SECRET` to long random text, and your SMTP login
   (`SMTP_USER` / `SMTP_PASSWORD` — for Gmail use an *App password*). XAMPP's MySQL works with the defaults
   (user `root`, empty password). No SMTP yet? Put `MAIL_ENABLED=false` and e-mails are printed in the Flask window.

## Every time
1. XAMPP: Apache + MySQL running.
2. `cd htdocs\Colorways-PHP-Integration\Colorways\backend` then `python app.py` — leave it open. The first start creates the database
   `colorways`, every table and the one administrator. (You can look at it in phpMyAdmin: http://localhost/phpmyadmin)
3. Open `http://localhost/<folder-path>/index.html` in a browser, replacing `<folder-path>` with the path to
   `Colorways` under `htdocs` (for example, `Colorways/index.html` if the folder is directly inside `htdocs`).
   VS Code Live Server redirects to the matching Apache URL because Live Server does not execute PHP.
   Sign in with account `Admin`, password `123456bro`.

## What's new in this version
Landing page · everything moved to PHP · shared smooth sidebar hover · Add Client + full client form (Company ID, TIN,
landline, industry…) · Enlarge quotation table · night-mode quotation module · saved date with time · unsaved quotation
kept in the browser · supplier delete (to Archive) · Download (PDF) in both previews · employee registration beside the
list, e-mailing the username + a temporary password (changed at first sign-in) · admin-set idle sign-out · Pending
default status + Cancelled (admin-only status editing) · approval → send-by-email flow · bell notifications ·
detailed, filterable/sortable activity log.

## Notes
* Only the administrator can edit a quotation's status. An employee asks for approval; once the admin approves, **Send via
  email** unlocks and asks for the address. The quotation goes out as a PDF attachment. Editing a quotation clears its approval.
* Archive: deleted employees, clients, items, suppliers, quotations and presets wait in the Archive until restored or deleted for good.
* Tests (no MySQL/PHP needed): `python backend/tests/test_api.py` and `python backend/tests/test_mail_and_idle.py`.