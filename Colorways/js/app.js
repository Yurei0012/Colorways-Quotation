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
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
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

  // The workspaces the administrator can switch on or off for each employee, in the order the
  // Edit Access dropdown lists them. The keys come from auth.js (which enforces them); an
  // employee with none switched on is restricted and can't sign in.
  const ACCESS_LABELS = {
    quotation: "Quotation",
    inventory: "Inventory",
    saved: "Saved Quotations",
    clients: "Clients",
    settings: "Settings",
  };
  const ACCESS = window.ColorwaysAuth.accessKeys.map((key) => ({ key, label: ACCESS_LABELS[key] || key }));

  const KEYS = { employees: "colorways.employees", logs: "colorways.logs", clients: "colorways.clients.v2", archives: "colorways.archives" };

  const access = (...on) => Object.fromEntries(ACCESS.map(({ key }) => [key, on.includes(key)]));

  // User accounts are fetched from the Flask API; never seed credentials in browser storage.
  const seedEmployees = () => [];

  const seedLogs = () => [
    { id: "l1", employee: "Sir Brame", at: "2026-10-16T02:01:08+08:00", activity: "Quotation Created", module: "Quotations", detail: "Created a new quotation." },
    { id: "l2", employee: "Maria Santos", at: "2026-10-15T21:15:54+08:00", activity: "Accessed Inventory", module: "Inventory", detail: "Opened the inventory list." },
    { id: "l3", employee: "Juan Dela Cruz", at: "2026-10-12T21:30:12+08:00", activity: "Added Item Inventory", module: "Inventory", detail: "Added a new inventory item." },
    { id: "l4", employee: "Ana Reyes", at: "2026-10-05T21:12:08+08:00", activity: "Edited Item Inventory", module: "Inventory", detail: "Edited an existing inventory item." },
    { id: "l5", employee: "Sir Brame", at: "2026-09-21T23:41:08+08:00", activity: "Login", module: "Administration", detail: "Signed in to the workspace." },
  ];

  // Sample clients. `purchased` and `quotations` are filled in by the Quotation page once it
  // exists; here they are just examples so the Clients table has something to show.
  const seedClients = () => [
    { id: "c1", name: "Sir Brome", company: "Brome, Food Eatery Industries", clientId: "1", address: "123 Rizal Avenue, Barangay San Jose", mobile: "0912-345-6789", purchased: [{ item: "A4 Bondpaper", qty: "3 Boxes" }], designation: "Company Owner", paymentTerms: "Cash on Delivery (COD)", quotations: 60 },
    { id: "c2", name: "Sir Niko", company: "Brome, Food Eatery Industries", clientId: "2", address: "123 Rizal Avenue, Barangay San Jose", mobile: "0912-345-6789", purchased: [{ item: "Crayons", qty: "3-PCS" }], designation: "Company Owner", paymentTerms: "Cash on Delivery (COD)", quotations: 1 },
    { id: "c3", name: "Sir Dayon", company: "Brome, Food Eatery Industries", clientId: "3", address: "123 Rizal Avenue, Barangay San Jose", mobile: "0912-345-6789", purchased: [{ item: "Pencil", qty: "10-PCS" }], designation: "Company Owner", paymentTerms: "Cash on Delivery (COD)", quotations: 4 },
    { id: "c4", name: "Sir Ryzen", company: "NVIDIA", clientId: "4", address: "123 Rizal Avenue, Barangay San Jose", mobile: "0912-345-6789", purchased: [{ item: "RYZEN 5 AMD", qty: "10-PCS" }], designation: "Company Owner", paymentTerms: "Cash on Delivery (COD)", quotations: 1 },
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

  const employees = [];
  const logs = load(KEYS.logs, seedLogs);
  const clients = load(KEYS.clients, seedClients);
  const archives = load(KEYS.archives, () => []); // copies of deleted records (Archives page)

  // Account access lives in MySQL. Only non-account demo data remains browser-local.
  persist(KEYS.logs, logs);
  persist(KEYS.clients, clients);
  persist(KEYS.archives, archives);

  // Log entries use the signed-in person's saved name (falling back to their role).
  const actorName = () => {
    const me = window.ColorwaysAuth.session();
    return (me && me.name) || (me && me.role === "employee" ? "Employee" : "Admin");
  };

  const newId = (prefix) => prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

  const store = {
    employees,
    logs,
    clients,
    archives,
    newId,
    saveEmployees: () => persist(KEYS.employees, employees),
    saveClients: () => persist(KEYS.clients, clients),
    // Keeps a copy of a deleted record for the admin-only Archives page. Call it right after the
    // record is removed. type: "Employee" | "Inventory" | "Client" | "Quotation" | "Quotation Preset".
    archive(type, record) {
      const copy = JSON.parse(JSON.stringify(record || {}));
      delete copy.password; // a sign-in password is never kept
      if (typeof copy.image === "string" && copy.image.startsWith("data:")) delete copy.image; // uploaded pictures are big
      archives.unshift({ id: newId("a"), type, archivedAt: new Date().toISOString(), archivedBy: actorName(), record: copy });
      persist(KEYS.archives, archives);
    },
    removeArchive(id) {
      const position = archives.findIndex((entry) => entry.id === id);
      if (position < 0) return false;
      archives.splice(position, 1);
      persist(KEYS.archives, archives);
      return true;
    },
    async restoreArchive(entry) {
      if (!entry || !entry.record) return false;
      const record = JSON.parse(JSON.stringify(entry.record));
      const storeList = (key, fallback = []) => {
        try {
          const raw = localStorage.getItem(key);
          const value = raw ? JSON.parse(raw) : fallback;
          return Array.isArray(value) ? value : fallback;
        } catch (_) {
          return fallback;
        }
      };
      const writeList = (key, value) => {
        try {
          localStorage.setItem(key, JSON.stringify(value));
          return true;
        } catch (_) {
          return false;
        }
      };

      try {
        switch (entry.type) {
          case "Employee": {
            const next = storeList(KEYS.employees, []);
            const index = next.findIndex((person) => String(person.id) === String(record.id));
            if (index >= 0) next.splice(index, 1, record);
            else next.unshift(record);
            employees.splice(0, employees.length, ...next);
            if (!writeList(KEYS.employees, next)) throw new Error("Couldn't save restored employee data.");
            break;
          }
          case "Client": {
            if (!window.ColorwaysClientApi || typeof window.ColorwaysClientApi.restore !== "function") {
              throw new Error("Client API not available.");
            }
            const restored = await window.ColorwaysClientApi.restore(record.id, record);
            const next = storeList(KEYS.clients, []);
            const index = next.findIndex((person) => String(person.id) === String(record.id));
            if (index >= 0) next.splice(index, 1, restored);
            else next.unshift(restored);
            clients.splice(0, clients.length, ...next);
            if (!writeList(KEYS.clients, next)) throw new Error("Couldn't save restored client data.");
            break;
          }
          case "Inventory": {
            const key = "colorways.inventory";
            const next = storeList(key, []);
            const index = next.findIndex((item) => String(item.id) === String(record.id));
            if (index >= 0) next.splice(index, 1, record);
            else next.unshift(record);
            if (!writeList(key, next)) throw new Error("Couldn't save restored inventory data.");
            break;
          }
          case "Quotation Preset": {
            const key = "colorways.quotation.presets";
            const next = storeList(key, []);
            const index = next.findIndex((preset) => String(preset.id) === String(record.id));
            if (index >= 0) next.splice(index, 1, record);
            else next.unshift(record);
            if (!writeList(key, next)) throw new Error("Couldn't save restored preset data.");
            break;
          }
          case "Quotation": {
            if (!window.ColorwaysQuotationApi || typeof window.ColorwaysQuotationApi.create !== "function") {
              throw new Error("Quotation API not available.");
            }
            const existing = await window.ColorwaysQuotationApi.list().catch(() => []);
            const match = existing.find((quotation) => String(quotation.id) === String(record.id) || String(quotation.quotationNo) === String(record.quotationNo));
            if (match) {
              await window.ColorwaysQuotationApi.update({ ...match, ...record });
            } else {
              await window.ColorwaysQuotationApi.create(record);
            }
            break;
          }
          default:
            return false;
        }
        return this.removeArchive(entry.id);
      } catch (_) {
        return false;
      }
    },
    addLog({ employee = actorName(), activity, module, detail = "" }) {
      logs.unshift({ id: newId("l"), employee, at: new Date().toISOString(), activity, module, detail });
      if (logs.length > 200) logs.length = 200;
      persist(KEYS.logs, logs);
    },
  };

  /* ---------- Sidebar ---------- */

  const isAdmin = session.role === "admin";

  // Every workspace in the sidebar. Each key is one of the Edit Access ticks, and each has its own
  // page (auth.js knows which). A page's data-page attribute must equal its `key` here, which is
  // how the sidebar knows which item to highlight.
  const WORKSPACES = [
    { key: "quotation", label: "Quotation", icon: "grid" },
    { key: "inventory", label: "Inventory", icon: "box" },
    { key: "clients", label: "Clients", icon: "clients" },
    { key: "saved", label: "Saved Quotations", icon: "cloud" },
    { key: "settings", label: "Settings", icon: "sliders" },
  ].map((workspace) => ({ ...workspace, href: window.ColorwaysAuth.pageFor(workspace.key) }));

  // The administrator sees everything; an employee sees only the workspaces the admin ticked
  // for them, and never the Employees section (that page is admin-only).
  const canOpen = (workspace) => isAdmin || Boolean(session.access[workspace.key]);

  const NAV = [
    ...(isAdmin ? [{ label: "Employees", icon: "users", href: "employees.html", pages: ["employees", "log", "archives"] }] : []),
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
      <a class="logo sidebar__logo" href="${window.ColorwaysAuth.homeFor(session)}" aria-label="Colorways">
        <img class="logo__img" src="../Images/colorwaysLogo.jpg" alt="Colorways">
      </a>
      <nav class="sidebar__nav" aria-label="Workspace">${items}</nav>
      <div class="sidebar__foot">
        <hr class="sidebar__rule">
        <button class="nav-item" type="button" data-logout title="Back to login">${icon("back", 20)}<span>Back to login</span></button>
        <div class="sidebar__bar rainbow" aria-hidden="true"></div>
      </div>`;

    host.addEventListener("click", async (event) => {
      const soon = event.target.closest("[data-soon]");
      if (soon) {
        toast(`${soon.dataset.soon} isn't part of this prototype yet.`);
        return;
      }
      if (event.target.closest("[data-logout]")) {
        await window.ColorwaysAuth.signOut();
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

  /* ---------- "Edit Access" dropdown (Register + Employees) ---------- */

  // A button that opens a checklist of every workspace. Build the markup with accessMenu.html(),
  // put it on the page, and call accessMenu.bind() once on an element that contains it (rows can be
  // re-rendered afterwards). Read the ticks back with accessMenu.read(menuElement).
  //
  // The checklist is position: fixed so the Employees table (which scrolls sideways) can't clip it.
  // The checkboxes keep data-access="<key>", so a page can listen for "change" on them as usual.
  const accessMenu = (() => {
    let open = null; // the menu whose checklist is showing

    const read = (menu) => {
      const ticks = {};
      $$("input[data-access]", menu).forEach((box) => { ticks[box.dataset.access] = box.checked; });
      return ticks;
    };

    // Marks the menu while nothing is ticked (CSS shows the "Restricted" tag / hint).
    const sync = (menu) => menu.toggleAttribute("data-empty", !Object.values(read(menu)).some(Boolean));

    /**
     * Markup for one menu. `access` is { key: boolean }. `id` must be unique on the page.
     * `owner` names the employee for screen readers; `hint` (optional) is a sentence shown under
     * the button while nothing is ticked — without it a small "Restricted" tag is shown instead.
     */
    function html(access, { id, owner = "", hint = "" } = {}) {
      const rows = ACCESS.map(({ key, label }) =>
        `<label class="access-menu__row"><span>${label}</span><input type="checkbox" data-access="${key}"${access && access[key] ? " checked" : ""}></label>`
      ).join("");
      const empty = !ACCESS.some(({ key }) => access && access[key]);
      const buttonName = owner ? ` aria-label="Edit access for ${escapeHtml(owner)}"` : "";
      const groupName = owner ? `Workspace edit access for ${owner}` : "Workspace access";
      return `
        <div class="access-menu" data-access-menu${empty ? " data-empty" : ""}>
          <button class="access-menu__btn" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="${escapeHtml(id)}"${buttonName}>
            <span>Edit Access</span>${icon("chevronDown", 14)}
          </button>
          ${hint ? `<p class="access-menu__hint">${escapeHtml(hint)}</p>` : '<span class="access-menu__flag">Restricted</span>'}
          <div class="access-menu__panel" id="${escapeHtml(id)}" role="group" aria-label="${escapeHtml(groupName)}" hidden>${rows}</div>
        </div>`;
    }

    function place(menu) {
      const button = $(".access-menu__btn", menu);
      const panel = $(".access-menu__panel", menu);
      const rect = button.getBoundingClientRect();
      const gap = 4;
      const room = panel.offsetHeight + gap + 8;
      // Open downwards unless that would run off the screen and there is more room above.
      const up = window.innerHeight - rect.bottom < room && rect.top > window.innerHeight - rect.bottom;
      const top = up ? rect.top - panel.offsetHeight - gap : rect.bottom + gap;
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - panel.offsetWidth - 8));
      panel.style.top = `${Math.round(top)}px`;
      panel.style.left = `${Math.round(left)}px`;
    }

    function setOpen(menu, on) {
      $(".access-menu__btn", menu).setAttribute("aria-expanded", String(on));
      $(".access-menu__panel", menu).hidden = !on;
      menu.classList.toggle("is-open", on);
      if (on) {
        open = menu;
        place(menu);
      } else if (open === menu) {
        open = null;
      }
    }

    const closeOpen = () => { if (open) setOpen(open, false); };

    // Page-wide: click elsewhere closes it; scrolling or resizing keeps it attached to its button.
    document.addEventListener("click", (event) => {
      if (open && !open.contains(event.target)) closeOpen();
    });
    const follow = () => { if (open) place(open); };
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);

    /** Wires every menu inside `root`, now and after later re-renders. Call once per root. */
    function bind(root) {
      root.addEventListener("click", (event) => {
        const button = event.target.closest(".access-menu__btn");
        if (!button || !root.contains(button)) return;
        const menu = button.closest("[data-access-menu]");
        const wasOpen = menu === open;
        closeOpen();
        if (!wasOpen) setOpen(menu, true);
      });

      root.addEventListener("change", (event) => {
        const menu = event.target.closest("[data-access-menu]");
        if (menu && event.target.matches("input[data-access]")) sync(menu);
      });

      root.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !open || !root.contains(open)) return;
        const button = $(".access-menu__btn", open);
        closeOpen();
        button.focus();
      });

      // Tabbing out of an open menu closes it.
      root.addEventListener("focusout", (event) => {
        const menu = event.target.closest && event.target.closest("[data-access-menu]");
        if (menu && menu === open && event.relatedTarget && !menu.contains(event.relatedTarget)) closeOpen();
      });
    }

    return { html, bind, read, sync };
  })();

  window.Colorways = Object.freeze({ $, $$, icon, hydrateIcons, escapeHtml, toast, flash, fieldError, store, ACCESS, WORKSPACES, canOpen, isAdmin, accessMenu });
})();
