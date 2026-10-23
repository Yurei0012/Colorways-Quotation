# Colorways-Quotation

## Run the Flask + MySQL app in VS Code

The Flask server serves the existing frontend and API from one origin. Open the
`Colorways` folder in VS Code (not the `html` folder or `index.html` via `file://`).

1. Install Python 3.9+ and MySQL 8+, then start the MySQL server.
2. In the VS Code terminal, from the `Colorways` folder, install the Python packages:

   ```powershell
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   py -m pip install -r backend\requirements.txt
   ```

3. Copy `.env.example` to `.env` and set the MySQL user/password and a long,
   random `FLASK_SECRET_KEY`. On the first start, the database
   `colorways_quotation` and its tables are created automatically. The MySQL
   account needs permission to create that database and its tables.
4. In VS Code, press **F5** and choose **Flask: Colorways Backend**, or run:

   ```powershell
   py backend\app.py
   ```

5. Open <http://127.0.0.1:5000/>. It redirects to the sign-in page at
   `html/index.html`. Do not open the HTML file directly or use Live Server;
   browser API calls need to reach Flask on the same origin.

The administrator username is **Admin**. Set `ADMIN_PASSWORD` in `.env` to the
requested initial password before first start; the value is stored as a hash
in MySQL. It is used only when the Admin row is first created, so changing it
later does not overwrite an existing account. Change the initial password in
Settings before putting the application on a public host. Use HTTPS and set
`FLASK_COOKIE_SECURE=true` in production.

## Stored data and archive

- `admins` stores the single seeded administrator account and password hash.
- `app_state` stores clients, inventory, suppliers, quotations, quotation
  presets, products, employees, logs, and PDF footer settings. The existing
  frontend loads these values from MySQL and saves its changes back to the
  server.
- `archive_entries` stores records removed from those lists. Use **Archive**
  in the app sidebar to restore a record or permanently delete it.

The API health check is available at `/api/health`. The server must be running
and MySQL reachable for protected pages and data changes to work.