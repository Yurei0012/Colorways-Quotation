# Colorways Flask backend

The Flask server serves the existing pages and handles account storage, sign-in, quotation APIs, and inventory APIs. MySQL stores users and their password hashes, roles, workspace permissions, quotation records with their line items, inventory items, and suppliers. Passwords are never returned to the browser.

## First run

From this `backend` folder in Windows Terminal:

```powershell
py -3.15 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `.env` with your local MySQL host, database username, and password. The supplied MySQL application account is `Bnome`; put its password in the quoted `MYSQL_PASSWORD` setting. Keep `.env` private; `.gitignore` excludes it. The app creates the configured database when it first connects and applies the idempotent table definitions from `../database/colorways-database.sql`. Keep schema scripts in the sibling `Colorways/database` folder. The MySQL account needs permission to create databases and tables. The separate MySQL root password is only needed when configuring MySQL itself; Flask connects with the application account above.

Create the first app administrator with a new password (the command prompts privately):

```powershell
.\.venv\Scripts\python.exe -m flask --app app create-admin
```

Start the app:

```powershell
.\.venv\Scripts\python.exe app.py
```

Open `http://127.0.0.1:5000/index.html`. Do not open the HTML files directly; they need the Flask session cookie. If you open the login page through VS Code Live Server on `localhost:5500`, it automatically forwards to Flask on port `5000`; the backend must be running for sign-in and database access to work.

Existing accounts in browser localStorage are not imported automatically. Create an admin with the command above, then register employees from the app. Existing non-account demo data remains browser-local.

New quotations and their line items are saved to MySQL and shared across authorized quotation workspaces. On first use, existing non-demo quotations in that browser's local storage are imported once; seeded demo quotations are not imported. Inventory items and suppliers are also saved to MySQL and shared with the Quotation catalogue. When the database inventory is empty, the Inventory page imports its existing browser inventory once. Client records and reusable quotation presets remain browser-local.
