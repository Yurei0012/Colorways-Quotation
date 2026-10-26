# Colorways Flask backend

The Flask server serves the existing pages and handles account storage, sign-in, quotation APIs, inventory APIs, and client APIs. MySQL stores users and their password hashes, roles, workspace permissions, quotation records with their line items, inventory items, suppliers, and client records. Passwords are never returned to the browser.

## First run

From the repository root (`Colorways-Quotation`), the backend is in `Colorways\backend`, so start it with:

```powershell
python .\Colorways\backend\app.py
```

For setup or to use the shorter commands below, first change to the backend folder:

```powershell
Set-Location .\Colorways\backend
```

Then run these commands from that `backend` folder in Windows Terminal:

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

In VS Code, the Flask backend also starts automatically when you open the project folder. Allow automatic tasks when VS Code asks the first time. The task uses the Python interpreter selected for the workspace and runs `backend/app.py`; install the dependencies and configure `backend/.env` first as described above. If automatic tasks are disabled, you can still start the backend with the command above.

Open `http://127.0.0.1:5000/index.html`. Do not open the HTML files directly; they need the Flask session cookie. If you open the login page through VS Code Live Server on `localhost:5500`, it automatically forwards to Flask on port `5000`; the backend must be running for sign-in and database access to work.

Existing accounts in browser localStorage are not imported automatically. Create an admin with the command above, then register employees from the app. Existing non-account demo data remains browser-local.

MySQL is the source of truth for accounts, quotations, inventory items, suppliers, and clients. These records use regular MySQL columns and related tables, including separate line-item tables for quotations and client purchase history; the schema does not use MySQL JSON columns. Existing databases are migrated automatically on first startup, with their stored records moved into the relational tables. Existing browser client records are imported once when the database has no clients. Browser localStorage is used only as a cache and for existing migration paths. Reusable quotation presets, the PDF footer, and activity logs remain browser-local.

Settings can export the accessible quotation and inventory data as a portable JSON backup and import that backup into MySQL. Quotation records are added individually, with duplicate IDs or quotation numbers skipped. Inventory is imported only when the MySQL catalog is empty. Employee access permissions still apply to each data type.

To move the entire database, an administrator can use **Settings → Copy the complete MySQL database → Download SQL**. This downloads a single, self-contained `colorways-database.sql` with the schema and all current rows. Importing it drops and recreates the listed Colorways tables before restoring their rows, replacing any existing records in those tables. Copy the downloaded file to the other computer, configure its backend `.env` to use the same `MYSQL_DATABASE` name, then import the dump into that computer's MySQL server (for example, from Command Prompt: `mysql -u USER -p < colorways-database.sql`). The `database/colorways-database.sql` file in the project is the schema definition used to create tables; it does not contain live records.
