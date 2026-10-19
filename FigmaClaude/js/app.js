/* Colorways workspace shell — shared by every page after sign-in.
   Renders the hover-expanding sidebar (admin or employee version), fills in the
   signed-in user, and exposes small helpers (icons, toast, data store) on
   window.Colorways. */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // auth.js already redirects signed-out visitors; this is a second check.
  const session = window.ColorwaysAuth && window.ColorwaysAuth.session();
  if (!session) {
    window.location.replace("index.html");
    return;
  }

  /* ---------- Helpers ---------- */

  const escapeHtml = (value) =>
    String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const PATHS = {
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    grid: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
    box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    clients: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="10" r="2.5"/><path d="M7.5 17c.8-2 2.6-3 4.5-3s3.7 1 4.5 3"/>',
    cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/><path d="m9.5 13.5 2 2 4-4"/>',
    sliders: '<circle cx="8" cy="7" r="2.5"/><path d="M12 7h8M4 7h1.5"/><circle cx="16" cy="17" r="2.5"/><path d="M4 17h9.5M18.5 17H20"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7"/><path d="M12 17h.01"/>',
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><line x1="4" y1="20" x2="20" y2="4"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="m19 6-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    undo: '<path d="M3 7v6h6"/><path d="M3 13a9 9 0 1 0 3-7.7L3 8"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    shield: '<path d="M12 3 4 6v6c0 4.5 3.2 8 8 9 4.8-1 8-4.5 8-9V6l-8-3z"/><path d="m9 12 2 2 4-4"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    userCircle: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3.5"/><path d="M18 19.5a6 6 0 0 0-12 0"/>',
    asterisk: '<path d="M12 5v14"/><path d="m5.5 8.5 13 7"/><path d="m18.5 8.5-13 7"/>',
    database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5"/><path d="M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a2 2 0 0 1-2.06 0L2 7"/>',
    pageFooter: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M5 15h14"/><path d="M9 18h6"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  };

  function icon(name, size = 16) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${PATHS[name] || ""}</svg>`;
  }

  function hydrateIcons(root = document) {
    $$("[data-icon]", root).forEach((el) => {
      el.innerHTML = icon(el.dataset.icon, Number(el.dataset.size) || 16);
    });
  }

  let toastHost = null;
  function toast(message, ms = 2600) {
    if (!toastHost) {
      toastHost = document.createElement("div");
      toastHost.className = "toast-host";
      toastHost.setAttribute("role", "status");
      toastHost.setAttribute("aria-live", "polite");
      document.body.append(toastHost);
    }
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    toastHost.append(el);
    setTimeout(() => el.remove(), ms);
  }

  /* ---------- Data store (localStorage, seeded with sample data) ---------- */

  // The workspaces the administrator can switch on or off for each employee.
  // (Quotation, Saved Quotations and Settings are open to everyone, so they aren't listed.)
  const ACCESS = [
    { key: "clients", label: "Clients" },
    { key: "inventory", label: "Inventory" },
  ];

  const KEYS = { employees: "colorways.employees", logs: "colorways.logs" };

  const access = (...on) => Object.fromEntries(ACCESS.map(({ key }) => [key, on.includes(key)]));

  // Sample data — replace with real records from your backend.
  const seedEmployees = () => [
    { id: "e1", name: "Sir Brame", email: "Sirbrame@gmail.com", password: "sample-pass-1", access: access("clients", "inventory") },
    { id: "e2", name: "Maria Santos", email: "maria.santos@example.com", password: "sample-pass-2", access: access("clients") },
    { id: "e3", name: "Juan Dela Cruz", email: "juan.delacruz@example.com", password: "sample-pass-3", access: access("inventory") },
    { id: "e4", name: "Ana Reyes", email: "ana.reyes@example.com", password: "sample-pass-4", access: access("clients", "inventory") },
    { id: "e5", name: "Paolo Lim", email: "paolo.lim@example.com", password: "sample-pass-5", access: access() },
  ];

  const seedLogs = () => [
    { id: "l1", employee: "Sir Brame", at: "2026-10-16T02:01:08+08:00", activity: "Quotation Created", module: "Quotations", detail: "Created a new quotation." },
    { id: "l2", employee: "Maria Santos", at: "2026-10-15T21:15:54+08:00", activity: "Accessed Inventory", module: "Inventory", detail: "Opened the inventory list." },
    { id: "l3", employee: "Juan Dela Cruz", at: "2026-10-12T21:30:12+08:00", activity: "Added Item Inventory", module: "Inventory", detail: "Added a new inventory item." },
    { id: "l4", employee: "Ana Reyes", at: "2026-10-05T21:12:08+08:00", activity: "Edited Item Inventory", module: "Inventory", detail: "Edited an existing inventory item." },
    { id: "l5", employee: "Sir Brame", at: "2026-09-21T23:41:08+08:00", activity: "Login", module: "Administration", detail: "Signed in to the workspace." },
  ];

  function load(key, seed) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const value = JSON.parse(raw);
        if (Array.isArray(value)) return value;
      }
    } catch (_) { /* fall through to seed */ }
    return seed();
  }

  function persist(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* in-memory only */ }
  }

  const employees = load(KEYS.employees, seedEmployees);
  const logs = load(KEYS.logs, seedLogs);

  // Employees saved earlier carry flags for Quotation, Saved Quotation and Settings. Those
  // can't be assigned any more, so trim every record to the current list. The Clients and
  // Inventory choices are kept exactly as they were.
  employees.forEach((employee) => {
    const saved = (employee && employee.access) || {};
    employee.access = Object.fromEntries(ACCESS.map(({ key }) => [key, Boolean(saved[key])]));
  });

  persist(KEYS.employees, employees);
  persist(KEYS.logs, logs);

  // Log entries use the signed-in person's saved name (falling back to their role).
  const actorName = () => {
    const me = window.ColorwaysAuth.session();
    return (me && me.name) || (me && me.role === "employee" ? "Employee" : "Admin");
  };

  const newId = (prefix) => prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

  const store = {
    employees,
    logs,
    newId,
    saveEmployees: () => persist(KEYS.employees, employees),
    addLog({ employee = actorName(), activity, module, detail = "" }) {
      logs.unshift({ id: newId("l"), employee, at: new Date().toISOString(), activity, module, detail });
      if (logs.length > 200) logs.length = 200;
      persist(KEYS.logs, logs);
    },
  };

  /* ---------- Sidebar ---------- */

  const isAdmin = session.role === "admin";

  // Every workspace in the sidebar. `always: true` means everyone signed in gets it; the
  // others (Clients, Inventory) are the ones the administrator switches on per employee,
  // and their keys match the checkboxes on the Register and Employees pages.
  // Every workspace has its own page. A page's data-page attribute must equal its `key` here,
  // which is how the sidebar knows which item to highlight.
  const WORKSPACES = [
    { key: "quotation", label: "Quotation", icon: "grid", href: "quotation.html", always: true },
    { key: "inventory", label: "Inventory", icon: "box", href: "inventory.html" },
    { key: "clients", label: "Clients", icon: "clients", href: "clients.html" },
    { key: "saved", label: "Saved Quotations", icon: "cloud", href: "savedquotations.html", always: true },
    { key: "settings", label: "Settings", icon: "sliders", href: "settings.html", always: true },
  ];

  // The administrator sees everything; an employee sees the open workspaces plus whichever
  // of Clients / Inventory the admin ticked for them, and never the Employees section
  // (that page is admin-only).
  const canOpen = (workspace) => isAdmin || workspace.always || Boolean(session.access[workspace.key]);

  const NAV = [
    ...(isAdmin ? [{ label: "Employees", icon: "users", href: "employees.html", pages: ["employees", "log"] }] : []),
    ...WORKSPACES
      .filter(canOpen)
      .map((w) => ({ label: w.label, icon: w.icon, href: w.href, pages: w.href ? [w.key] : undefined })),
  ];

  function renderSidebar() {
    const host = $("#sidebar");
    if (!host) return;
    const page = document.body.dataset.page;

    const items = NAV.map((item) => {
      const active = Boolean(item.pages && item.pages.includes(page));
      const inner = `${icon(item.icon, 20)}<span>${item.label}</span>`;
      return item.href
        ? `<a class="nav-item${active ? " is-active" : ""}" href="${item.href}"${active ? ' aria-current="page"' : ""} title="${item.label}">${inner}</a>`
        : `<button class="nav-item" type="button" data-soon="${item.label}" title="${item.label}">${inner}</button>`;
    }).join("");

    host.innerHTML = `
      <a class="logo sidebar__logo" href="${window.ColorwaysAuth.homeFor(session.role)}" aria-label="Colorways">
        <img class="logo__img" src="../Images/colorwaysLogo.jpg" alt="Colorways">
      </a>
      <nav class="sidebar__nav" aria-label="Workspace">${items}</nav>
      <div class="sidebar__foot">
        <button class="nav-item" type="button" data-soon="Help &amp; resources" title="Help &amp; resources">${icon("help", 20)}<span>Help &amp; resources</span></button>
        <hr class="sidebar__rule">
        <button class="nav-item" type="button" data-logout title="Back to login">${icon("back", 20)}<span>Back to login</span></button>
        <div class="sidebar__bar rainbow" aria-hidden="true"></div>
      </div>`;

    host.addEventListener("click", (event) => {
      const soon = event.target.closest("[data-soon]");
      if (soon) {
        toast(`${soon.dataset.soon} isn't part of this prototype yet.`);
        return;
      }
      if (event.target.closest("[data-logout]")) {
        window.ColorwaysAuth.signOut();
        window.location.href = "index.html";
      }
    });
  }

  /* ---------- Page wiring ---------- */

  renderSidebar();
  hydrateIcons();

  $$("[data-user-email]").forEach((el) => { el.textContent = session.email; });
  $$("[data-user-initial]").forEach((el) => { el.textContent = session.email.charAt(0).toUpperCase(); });
  $$("[data-user-badge]").forEach((el) => { el.textContent = isAdmin ? "Admin Access" : (el.dataset.employeeLabel || "Employee"); });

  // Any [data-close] button closes its dialog; clicking the backdrop does too.
  document.addEventListener("click", (event) => {
    const closer = event.target.closest("[data-close]");
    if (closer) {
      const dialog = closer.closest("dialog");
      if (dialog) dialog.close();
      return;
    }
    if (event.target instanceof HTMLDialogElement && event.target.classList.contains("modal")) {
      event.target.close();
    }
  });

  // One-shot message that survives a page change (e.g. "Maria was added." after Register).
  const FLASH_KEY = "colorways.flash";

  function flash(message) {
    try { sessionStorage.setItem(FLASH_KEY, message); } catch (_) { /* ignore */ }
  }

  try {
    const pending = sessionStorage.getItem(FLASH_KEY);
    if (pending) {
      sessionStorage.removeItem(FLASH_KEY);
      toast(pending);
    }
  } catch (_) { /* ignore */ }

  // Shows (or clears, when text is empty) the inline error under a form field.
  function fieldError(input, text) {
    const field = input.closest(".field");
    const error = field && field.querySelector(".field__error");
    if (text) {
      input.setAttribute("aria-invalid", "true");
      if (error) {
        error.textContent = text;
        error.hidden = false;
      }
    } else {
      input.removeAttribute("aria-invalid");
      if (error) {
        error.textContent = "";
        error.hidden = true;
      }
    }
  }

  window.Colorways = Object.freeze({ $, $$, icon, hydrateIcons, escapeHtml, toast, flash, fieldError, store, ACCESS, WORKSPACES, canOpen, isAdmin });
})();
