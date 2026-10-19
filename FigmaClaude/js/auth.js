/* Colorways — minimal client-side sign-in gate (prototype only).

   Two kinds of account can sign in:
     • administrators    — one or more. The first starts as imabnome@gmail.com / 12345.
                           Every admin has the same powers and can change their own name,
                           email and password in Settings (kept in localStorage).
     • normal employees  — the accounts an admin creates on the Register page
                           (kept in localStorage with the Employees list)

   Adding administrators (no page or button needed)
     A. In code: add a line to SEED_ADMINS below. Each browser picks it up the next time
        it loads any page.
     B. From the browser console, while signed in as an admin:
          ColorwaysAuth.addAdmin({ name: "Jane", email: "jane@example.com", password: "a-long-password" })
          ColorwaysAuth.listAdmins()          // id, name and email of every admin
          ColorwaysAuth.removeAdmin("<id>")   // never the last admin, never yourself

   What an employee can open is decided by the "Edit Access" ticks an admin sets on the
   Register and Employees pages: quotation, inventory, saved (Saved Quotations), clients
   and settings. An employee with none ticked is restricted: the correct email and password
   are refused with RESTRICTED_MESSAGE, and an employee who is already signed in when the
   last tick is removed is sent back to the sign-in page with the same message.

   Pages mark themselves on <html>:
     data-protected          anyone signed in may open it
     data-role="admin"       any administrator       (Employees, Log, Register)
     data-role="employee"    only a normal employee   (no page uses this right now)
     data-access="clients"   an administrator, or an employee the admin ticked that box for
                             (quotation, inventory, saved, clients or settings)
   Anyone who isn't allowed is sent to the sign-in page, or to their landing page (admin:
   Employees; employee: the first workspace they have, normally Quotation).

   IMPORTANT: the defaults live in front-end code and every account is stored in
   the browser unencrypted, so anyone with access to the page source or the
   browser can read them. That's fine for a prototype, but before this goes live,
   move all of this to a server and issue a real session cookie.

   To get back to the starting admin login, clear this site's data (localStorage). */
(() => {
  "use strict";

  /* ---------- Administrators that exist from the start ---------- */

  // One line per administrator. `id` must be unique and never reused (it is what a signed-in
  // session points at, so an admin can change their email without being signed out).
  //
  // A line is copied into a browser ONCE, the first time that browser loads a page after the
  // line exists. After that the browser's own copy rules: a password changed in Settings is
  // not overwritten by this file, and an admin removed with removeAdmin() does not come back.
  // To start over, clear the site's data.
  const SEED_ADMINS = [
    { id: "admin", name: "", email: "imabnome@gmail.com", password: "12345" },
    { id: "admin", name: "", email: "1", password: "1" },
    // { id: "admin2", name: "Second Admin", email: "second.admin@example.com", password: "change-this-password" },
  ];

  const SESSION_KEY = "colorways.session";
  const ADMINS_KEY = "colorways.admins";        // { seeded: [ids already copied from SEED_ADMINS], list: [...] }
  const LEGACY_ADMIN_KEY = "colorways.admin";   // the old single-administrator record, migrated once
  const EMPLOYEES_KEY = "colorways.employees";  // shared with the Employees page (app.js)
  const NOTICE_KEY = "colorways.notice";        // one-shot message for the sign-in page
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  // What an admin can switch on per employee, in the order the Edit Access dropdown lists it.
  const ACCESS_KEYS = ["quotation", "inventory", "saved", "clients", "settings"];

  // Every workspace and its page, in sidebar order. A new employee lands on the first one they have.
  const WORKSPACE_PAGES = [
    { key: "quotation", href: "quotation.html" },
    { key: "inventory", href: "inventory.html" },
    { key: "clients", href: "clients.html" },
    { key: "saved", href: "savedquotations.html" },
    { key: "settings", href: "settings.html" },
  ];

  // Shown on the sign-in page to an employee whose account has no access ticked.
  const RESTRICTED_MESSAGE = "Your account is restricted to all access. Please contact an administrator.";

  // Employees saved before these three could be switched off had them on for everyone, so a
  // record that has no value at all for one of them keeps it on. An explicit false is respected.
  const LEGACY_OPEN = ["quotation", "saved", "settings"];

  const normalise = (value) => String(value || "").trim().toLowerCase();
  const allAccess = (on) => Object.fromEntries(ACCESS_KEYS.map((key) => [key, on]));

  /** Any stored access value, as { quotation, inventory, saved, clients, settings } booleans. */
  function normaliseAccess(raw) {
    const saved = raw && typeof raw === "object" ? raw : {};
    return Object.fromEntries(ACCESS_KEYS.map((key) => [
      key,
      typeof saved[key] === "boolean" ? saved[key] : LEGACY_OPEN.includes(key),
    ]));
  }

  const hasAnyAccess = (access) => ACCESS_KEYS.some((key) => access && access[key]);

  /* ---------- Stored accounts: employees ---------- */

  function readEmployees() {
    try {
      const list = JSON.parse(localStorage.getItem(EMPLOYEES_KEY) || "[]");
      return Array.isArray(list) ? list.filter((e) => e && typeof e === "object") : [];
    } catch (_) {
      return [];
    }
  }

  function writeEmployees(list) {
    try {
      localStorage.setItem(EMPLOYEES_KEY, JSON.stringify(list));
      return true;
    } catch (_) {
      return false;
    }
  }

  /* ---------- Stored accounts: administrators ---------- */

  /** A valid admin record ({ id, name, email, password }) or null. */
  function cleanAdmin(raw) {
    if (!raw || typeof raw !== "object") return null;
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    const email = typeof raw.email === "string" ? raw.email.trim() : "";
    if (!id || !email || typeof raw.password !== "string" || !raw.password) return null;
    return { id, name: typeof raw.name === "string" ? raw.name : "", email, password: raw.password };
  }

  /** Drops records that repeat an id or an email (the first one wins). */
  function dedupe(list) {
    const ids = new Set();
    const emails = new Set();
    return list.filter((a) => {
      const email = normalise(a.email);
      if (ids.has(a.id) || emails.has(email)) return false;
      ids.add(a.id);
      emails.add(email);
      return true;
    });
  }

  function readStoredAdmins() {
    try {
      const saved = JSON.parse(localStorage.getItem(ADMINS_KEY) || "null");
      if (saved && typeof saved === "object" && Array.isArray(saved.list)) {
        const seeded = Array.isArray(saved.seeded) ? saved.seeded.filter((id) => typeof id === "string") : [];
        return { seeded, list: saved.list };
      }
    } catch (_) { /* storage unavailable or corrupt */ }
    return null;
  }

  function writeAdmins(list, seeded) {
    try {
      localStorage.setItem(ADMINS_KEY, JSON.stringify({ seeded, list }));
      return true;
    } catch (_) {
      return false;
    }
  }

  function readLegacyAdmin() {
    try {
      const saved = JSON.parse(localStorage.getItem(LEGACY_ADMIN_KEY) || "null");
      return saved && typeof saved === "object" ? cleanAdmin({ ...saved, id: "admin" }) : null;
    } catch (_) {
      return null;
    }
  }

  const seedAdmins = () => dedupe(SEED_ADMINS.map(cleanAdmin).filter(Boolean));

  /**
   * Every administrator, as { id, name, email, password }.
   * Order of precedence: what this browser has saved, then the old single-admin record
   * (migrated once), then any new lines in SEED_ADMINS. There is always at least one.
   */
  function admins() {
    const stored = readStoredAdmins();
    let list = [];
    let seeded = [];
    let changed = false;
    let migrated = false;

    if (stored) {
      list = dedupe(stored.list.map(cleanAdmin).filter(Boolean));
      seeded = stored.seeded.slice();
    } else {
      const legacy = readLegacyAdmin();
      if (legacy) {
        list = [legacy];
        migrated = true;
      }
      changed = true;
    }

    // Copy in any seed this browser hasn't seen yet.
    const taken = new Set([...list, ...readEmployees()].map((a) => normalise(a.email)));
    for (const seed of seedAdmins()) {
      if (list.some((a) => a.id === seed.id)) {
        if (!seeded.includes(seed.id)) { seeded.push(seed.id); changed = true; }
      } else if (!seeded.includes(seed.id)) {
        if (taken.has(normalise(seed.email))) {
          console.warn(`Colorways: SEED_ADMINS entry "${seed.id}" was skipped because ${seed.email} already has an account.`);
          continue;
        }
        list.push(seed);
        taken.add(normalise(seed.email));
        seeded.push(seed.id);
        changed = true;
      }
    }

    // Never lock everyone out (e.g. a corrupt save): fall back to the built-in list.
    if (!list.length) return seedAdmins();

    if (changed && writeAdmins(list, seeded) && migrated) {
      try { localStorage.removeItem(LEGACY_ADMIN_KEY); } catch (_) { /* ignore */ }
    }
    return list.map((a) => ({ ...a }));
  }

  /** Saves the whole admin list, keeping track of which seeds were already copied. */
  function saveAdmins(list) {
    const stored = readStoredAdmins();
    return writeAdmins(list, stored ? stored.seeded : seedAdmins().map((a) => a.id));
  }

  /* ---------- Session ---------- */

  /**
   * Where an account starts. Pass the signed-in account (from session()): an admin starts on
   * Employees; an employee starts on the first workspace they have, normally Quotation. An
   * account with no access has nowhere to go, so it is sent to the sign-in page.
   * (A bare role string still works: "admin" → Employees, anything else → Quotation.)
   */
  function homeFor(who) {
    const role = typeof who === "string" ? who : who && who.role;
    if (role === "admin") return "employees.html";
    if (!who || typeof who === "string") return "quotation.html";
    const first = WORKSPACE_PAGES.find((w) => who.access && who.access[w.key]);
    return first ? first.href : "index.html";
  }

  /** The page that belongs to a workspace key (sidebar links use this). */
  const pageFor = (key) => (WORKSPACE_PAGES.find((w) => w.key === key) || {}).href;

  /**
   * Works out who is signed in. Read fresh from storage every time so that changes made
   * elsewhere apply on the next page load (new workspace access takes effect, a deleted
   * employee or removed admin is signed out).
   *   me          the account, or null when nobody valid is signed in:
   *               { role: "admin" | "employee", id, name, email, access: { quotation, … } }
   *   restricted  true when the account exists but has no access ticked, so it can't be used
   */
  function resolveSession() {
    const nobody = { me: null, restricted: false };
    let data;
    try {
      data = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
    } catch (_) {
      return nobody; // storage unavailable or corrupt — treat as signed out
    }
    if (!data) return nobody;

    if (data.role === "admin") {
      const list = admins();
      // Sessions point at the admin's id; an older session that only has an email still works.
      const current = data.id
        ? list.find((a) => a.id === data.id)
        : list.find((a) => normalise(a.email) === normalise(data.email));
      if (!current) return nobody;
      return {
        me: { role: "admin", id: current.id, name: current.name, email: current.email, access: allAccess(true) },
        restricted: false,
      };
    }

    if (data.role === "employee") {
      const employee = readEmployees().find((e) => e.id === data.id);
      if (!employee) return nobody;
      const access = normaliseAccess(employee.access);
      if (!hasAnyAccess(access)) return { me: null, restricted: true };
      return {
        me: {
          role: "employee",
          id: employee.id,
          name: String(employee.name || ""),
          email: String(employee.email || ""),
          access,
        },
        restricted: false,
      };
    }

    return nobody;
  }

  /** The signed-in account (see resolveSession), or null. A restricted employee counts as signed out. */
  const session = () => resolveSession().me;

  /**
   * Checks an email + password against every administrator and every employee.
   * Returns { role: "admin", id } or { role: "employee", id } — or null if it doesn't match.
   * An employee with no access ticked gets { role: "employee", id, restricted: true }, and
   * only when the password is right (a wrong password never reveals that the account exists).
   * The email is case-insensitive; the password is not.
   */
  function authenticate(account, password) {
    const email = normalise(account);
    if (!email || !password) return null;

    const match = admins().find((a) => normalise(a.email) === email);
    if (match) return password === match.password ? { role: "admin", id: match.id } : null;

    const employee = readEmployees().find((e) => normalise(e.email) === email);
    if (employee && typeof employee.password === "string" && employee.password === password) {
      const identity = { role: "employee", id: employee.id };
      if (!hasAnyAccess(normaliseAccess(employee.access))) identity.restricted = true;
      return identity;
    }
    return null;
  }

  /** Starts a session for this browser tab. Returns false if it couldn't be stored. */
  function start(identity) {
    if (!identity || !identity.id || identity.restricted) return false;
    const data = { role: identity.role === "admin" ? "admin" : "employee", id: identity.id, at: Date.now() };
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
      return session() !== null;
    } catch (_) {
      return false;
    }
  }

  function signOut() {
    try { sessionStorage.removeItem(SESSION_KEY); } catch (_) { /* ignore */ }
  }

  /** Leaves a one-shot note for the sign-in page (e.g. "restricted"). */
  function setNotice(kind) {
    try { sessionStorage.setItem(NOTICE_KEY, kind); } catch (_) { /* ignore */ }
  }

  /** Reads and clears that note. The sign-in page calls this once when it loads. */
  function takeNotice() {
    try {
      const kind = sessionStorage.getItem(NOTICE_KEY);
      if (kind) sessionStorage.removeItem(NOTICE_KEY);
      return kind || "";
    } catch (_) {
      return "";
    }
  }

  /* ---------- The signed-in account's own details (used by Settings) ---------- */

  function profile() {
    const me = session();
    return me ? { name: me.name, email: me.email } : { name: "", email: "" };
  }

  /** True if ANOTHER account (any admin or employee, not the signed-in one) uses this email. */
  function emailInUse(email) {
    const target = normalise(email);
    const me = session();
    const accounts = [
      ...admins().map((a) => ({ role: "admin", id: a.id, email: a.email })),
      ...readEmployees().map((e) => ({ role: "employee", id: e.id, email: e.email })),
    ];
    return accounts.some((a) => !(me && a.role === me.role && a.id === me.id) && normalise(a.email) === target);
  }

  /** True if ANY account (including the signed-in one) uses this email. Used when creating accounts. */
  function emailTaken(email) {
    const target = normalise(email);
    return [...admins(), ...readEmployees()].some((a) => normalise(a.email) === target);
  }

  /** Saves a new name/email for the signed-in account. Returns false on failure. */
  function updateProfile({ name, email }) {
    const me = session();
    if (!me) return false;
    const next = { name: String(name).trim(), email: String(email).trim() };

    if (me.role === "admin") {
      const list = admins();
      const index = list.findIndex((a) => a.id === me.id);
      if (index < 0) return false;
      list[index] = { ...list[index], ...next };
      // The session follows the admin's id, so changing the email doesn't sign them out.
      return saveAdmins(list);
    }

    const list = readEmployees();
    const index = list.findIndex((e) => e.id === me.id);
    if (index < 0) return false;
    list[index] = { ...list[index], ...next };
    return writeEmployees(list);
  }

  function checkPassword(password) {
    const me = session();
    if (!me) return false;
    const record = me.role === "admin"
      ? admins().find((a) => a.id === me.id)
      : readEmployees().find((e) => e.id === me.id);
    return Boolean(record) && typeof record.password === "string" && record.password === password;
  }

  /** Saves a new password for the signed-in account. Returns false on failure. */
  function setPassword(password) {
    const me = session();
    if (!me) return false;
    const next = String(password);

    if (me.role === "admin") {
      const list = admins();
      const index = list.findIndex((a) => a.id === me.id);
      if (index < 0) return false;
      list[index] = { ...list[index], password: next };
      return saveAdmins(list);
    }

    const list = readEmployees();
    const index = list.findIndex((e) => e.id === me.id);
    if (index < 0) return false;
    list[index] = { ...list[index], password: next };
    return writeEmployees(list);
  }

  /* ---------- Managing administrators (any signed-in admin) ---------- */

  const fail = (error) => ({ ok: false, error });

  function requireAdminSession() {
    const me = session();
    return me && me.role === "admin" ? me : null;
  }

  /** id, name and email of every admin (never the passwords). Empty unless an admin is signed in. */
  function listAdmins() {
    return requireAdminSession() ? admins().map(({ id, name, email }) => ({ id, name, email })) : [];
  }

  /** Creates another administrator. Returns { ok: true, id } or { ok: false, error }. */
  function addAdmin({ name, email, password } = {}) {
    if (!requireAdminSession()) return fail("Only an administrator can add administrators.");

    const cleanName = String(name || "").trim();
    const cleanEmail = String(email || "").trim();
    const cleanPassword = String(password || "");
    if (!cleanName) return fail("Enter a name.");
    if (!EMAIL_RE.test(cleanEmail)) return fail("Enter a valid email address.");
    if (cleanPassword.length < 8) return fail("Use a password of at least 8 characters.");
    if (emailTaken(cleanEmail)) return fail("That email already has an account.");

    const list = admins();
    const used = new Set([...list.map((a) => a.id), ...seedAdmins().map((a) => a.id)]);
    let id;
    do {
      id = "a" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
    } while (used.has(id));

    list.push({ id, name: cleanName, email: cleanEmail, password: cleanPassword });
    return saveAdmins(list) ? { ok: true, id } : fail("Couldn't save. Your browser may be blocking storage.");
  }

  /** Removes an administrator. Never yourself and never the last one. */
  function removeAdmin(id) {
    const me = requireAdminSession();
    if (!me) return fail("Only an administrator can remove administrators.");

    const list = admins();
    const index = list.findIndex((a) => a.id === id);
    if (index < 0) return fail("There is no administrator with that id.");
    if (id === me.id) return fail("You can't remove the account you're signed in with.");
    if (list.length <= 1) return fail("There must always be at least one administrator.");

    list.splice(index, 1);
    return saveAdmins(list) ? { ok: true } : fail("Couldn't save. Your browser may be blocking storage.");
  }

  /* ---------- Page guard ---------- */

  function allowed(me, root) {
    const role = root.getAttribute("data-role");
    if (role && me.role !== role) return false;
    const access = root.getAttribute("data-access");
    if (access && !(me.role === "admin" || me.access[access])) return false;
    return true;
  }

  // Runs before anything paints: wrong pages bounce away instead of flashing.
  const root = document.documentElement;
  if (root.hasAttribute("data-protected")) {
    const { me, restricted } = resolveSession();
    if (!me) {
      root.style.visibility = "hidden";
      if (restricted) {
        // An admin removed this employee's last access while they were signed in.
        signOut();
        setNotice("restricted");
      }
      window.location.replace("index.html");
    } else if (!allowed(me, root)) {
      root.style.visibility = "hidden";
      window.location.replace(homeFor(me));
    }
  }

  window.ColorwaysAuth = Object.freeze({
    authenticate, start, session, signOut, homeFor, pageFor, takeNotice,
    profile, emailInUse, emailTaken, updateProfile, checkPassword, setPassword,
    listAdmins, addAdmin, removeAdmin,
    accessKeys: Object.freeze(ACCESS_KEYS.slice()),
    normaliseAccess,
    RESTRICTED_MESSAGE,
  });
})();
