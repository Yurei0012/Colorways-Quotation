# Colorways Quotation System — Flask + MySQL

```
Colorways/
├─ html/  css/  js/  Images/     the website (Images/ is your existing folder)
├─ backend/                      Flask API + MySQL  (replaces the old app.py stub)
└─ .vscode/settings.json         stops Live Server reloading when backend files change
```

## One-time setup
1. Install MySQL and make sure it is running.
2. In a terminal:
   ```
   cd backend
   pip install -r requirements.txt
   copy .env.example .env          (Mac/Linux: cp .env.example .env)
   ```
3. Open `backend/.env`, set `MYSQL_USER`, `MYSQL_PASSWORD` and a long random `SECRET_KEY`.

## Every time
1. `cd backend` then `python app.py` (leave it running). The first start creates the `colorways`
   database, all tables, and the one administrator.
2. In VS Code, right-click `html/index.html` and choose **Open with Live Server** (Go Live).
3. Sign in: account `Admin`, password `123456bro`.

No Live Server? Open http://127.0.0.1:5000 — Flask serves the pages too.
API on another address? Put `<script>window.COLORWAYS_API="http://host:port"</script>` above `api.js`.

## What is in the database
Only the administrator (account **Admin**, password **123456bro**, stored hashed). Everything else starts empty.
Tables: users, suppliers, inventory_items, clients, quotations, quotation_items, presets, activity_logs,
app_settings (PDF footer), password_resets, **archive**. See `backend/schema.sql`.

## Archive (soft delete)
Deleting an employee, client, inventory item, quotation or preset moves a full copy into the `archive`
table (Archive page, administrator only). From there: **Restore**, or **Delete permanently**.

## Notes
* Forgot password e-mails a 6-digit code. With no SMTP in `.env` the code is printed in the backend terminal.
* The Employees "show password" button still works: employee passwords are stored encrypted (reversible)
  beside the sign-in hash. The admin password is hash-only.
* Tests (no MySQL needed): `python backend/tests/test_api.py`
