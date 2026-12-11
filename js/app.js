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
    window.location.replace("login.php");
    return;
  }

  /* ---------- Helpers ---------- */

  const escapeHtml = (value) =>
    String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const PERSON_NAME_ERROR = "Use letters, spaces, commas, apostrophes, periods, and hyphens only.";
  const PERSON_NAME_RE = /^[\p{L}\p{M} ,.'’‘\-‐‑‒–—]+$/u;
  function isPersonName(value) {
    const name = String(value ?? "").trim();
    return PERSON_NAME_RE.test(name) && /\p{L}/u.test(name);
  }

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
    archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8"/><path d="M10 12h4"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    printer: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/><path d="M18 12h.01"/>',
    send: '<path d="m22 2-11 11"/><path d="M22 2 15 22l-4-9-9-4z"/>',
    expand: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/>',
    shrink: '<path d="M4 14h6v6"/><path d="M20 10h-6V4"/><path d="m14 10 7-7"/><path d="m3 21 7-7"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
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

  function addActionTooltips(root = document) {
    const controls = [];
    if (root.matches && root.matches("button[aria-label], a[aria-label]")) controls.push(root);
    controls.push(...$$("button[aria-label], a[aria-label]", root));
    controls.forEach((control) => {
      if (!control.hasAttribute("title") || !control.getAttribute("title").trim()) {
        control.setAttribute("title", control.getAttribute("aria-label"));
      }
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


  /* ---------- Confirmation pop-up (replaces the browser's default confirm box) ---------- */

  // confirmDialog({ title, message, confirmText, cancelText, danger }) -> Promise<boolean>
  function confirmDialog(options = {}) {
    const opts = typeof options === "string" ? { message: options } : options;
    return new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.className = "modal confirm-dialog";
      dialog.setAttribute("aria-labelledby", "confirm-dialog-title");
      dialog.innerHTML = `
        <div class="modal__body confirm-dialog__body">
          <span class="confirm-dialog__icon${opts.danger ? " is-danger" : ""}" aria-hidden="true">${icon(opts.danger ? "trash" : "shield", 22)}</span>
          <h2 id="confirm-dialog-title">${escapeHtml(opts.title || "Please confirm")}</h2>
          <p class="modal__lead">${escapeHtml(opts.message || "Are you sure you want to continue?").replace(/\n/g, "<br>")}</p>
        </div>
        <div class="modal__foot">
          <button class="button button--ghost" type="button" data-confirm-cancel>${escapeHtml(opts.cancelText || "Cancel")}</button>
          <button class="button${opts.danger ? " button--danger" : ""}" type="button" data-confirm-ok>${escapeHtml(opts.confirmText || "Confirm")}</button>
        </div>`;
      let answer = false;
      dialog.addEventListener("click", (event) => {
        if (event.target.closest("[data-confirm-ok]")) { answer = true; dialog.close(); }
        else if (event.target.closest("[data-confirm-cancel]") || event.target === dialog) dialog.close();
      });
      dialog.addEventListener("close", () => { dialog.remove(); resolve(answer); });
      document.body.append(dialog);
      dialog.showModal();
      $("[data-confirm-ok]", dialog).focus();
    });
  }

  function choiceDialog(options = {}) {
    return new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.className = "modal confirm-dialog confirm-dialog--choices";
      dialog.setAttribute("aria-labelledby", "choice-dialog-title");
      dialog.innerHTML = `
        <div class="modal__body confirm-dialog__body">
          <span class="confirm-dialog__icon" aria-hidden="true">${icon("shield", 22)}</span>
          <h2 id="choice-dialog-title">${escapeHtml(options.title || "Please choose")}</h2>
          <p class="modal__lead">${escapeHtml(options.message || "Choose an option.").replace(/\n/g, "<br>")}</p>
        </div>
        <div class="modal__foot">
          <button class="button button--ghost" type="button" data-choice="cancel">${escapeHtml(options.cancelText || "Cancel")}</button>
          <button class="button button--ghost" type="button" data-choice="no">${escapeHtml(options.noText || "No")}</button>
          <button class="button" type="button" data-choice="yes">${escapeHtml(options.yesText || "Yes")}</button>
        </div>`;
      let answer = "cancel";
      dialog.addEventListener("click", (event) => {
        const choice = event.target.closest("[data-choice]");
        if (choice) { answer = choice.dataset.choice; dialog.close(); }
        else if (event.target === dialog) dialog.close();
      });
      dialog.addEventListener("close", () => { dialog.remove(); resolve(answer); });
      document.body.append(dialog);
      dialog.showModal();
      $('[data-choice="no"]', dialog).focus();
    });
  }

  /* ---------- Workspace access ticks ---------- */

  // The workspaces the administrator can switch on or off for each employee, in the order the
  // Edit Access dropdown lists them. The keys come from auth.js; the server enforces them.
  const ACCESS_LABELS = {
    quotation: "Quotation",
    inventory: "Inventory",
    saved: "Saved Quotations",
    clients: "Clients",
    settings: "Settings",
  };
  const ACCESS = window.ColorwaysAuth.accessKeys.map((key) => ({ key, label: ACCESS_LABELS[key] || key }));

  const api = window.ColorwaysAPI;

  /** Shows the server's message (or `fallback`) as a toast. Returns the message. */
  function reportError(error, fallback = "Something went wrong. Please try again.") {
    const message = (error && error.message) || fallback;
    toast(message, 4500);
    return message;
  }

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

  const NAV = [];
  if (isAdmin) {
    NAV.push(
      { label: "Dashboard", icon: "database", href: "dashboard.php", pages: ["dashboard"] },
      { label: "Employees", icon: "users", href: "employees.php", pages: ["employees", "log"] },
    );
  }
  NAV.push(...WORKSPACES
    .filter(canOpen)
    .map((w) => ({ label: w.label, icon: w.icon, href: w.href, pages: w.href ? [w.key] : undefined })));
  if (isAdmin) NAV.push({ label: "Archive", icon: "archive", href: "archive.php", pages: ["archive"] });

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
        <img class="logo__img" src="Images/colorwaysLogo.jpg" alt="Colorways">
      </a>
      <nav class="sidebar__nav" aria-label="Workspace">${items}</nav>
      <div class="sidebar__foot">
        <hr class="sidebar__rule">
        <button class="nav-item" type="button" data-logout title="Logout">${icon("back", 20)}<span>Logout</span></button>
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
        window.location.href = "login.php";
      }
    });
  }

  /* ---------- Page wiring ---------- */

  renderSidebar();
  const workspaceNotification = takeNotificationTarget("workspace");
  if (workspaceNotification) {
    const workspace = WORKSPACES.find((item) => item.key === workspaceNotification.id);
    const navItem = workspace && [...$("#sidebar").querySelectorAll(".nav-item")].find((item) => item.getAttribute("href") === workspace.href);
    highlightNotification(navItem);
  }
  hydrateIcons();
  addActionTooltips();
  new MutationObserver((changes) => {
    changes.forEach((change) => {
      if (change.type === "attributes") addActionTooltips(change.target);
      else change.addedNodes.forEach((node) => {
        if (node.nodeType === Node.ELEMENT_NODE) addActionTooltips(node);
      });
    });
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-label"] });

  // Ask the server who this really is. If an admin changed this account's access (or removed it)
  // since the page opened, the page follows straight away.
  window.ColorwaysAuth.refresh().then((fresh) => {
    if (!fresh) return;
    const same = JSON.stringify(fresh.access) === JSON.stringify(session.access) && fresh.role === session.role;
    if (!same) window.location.reload();
    $$("[data-user-email]").forEach((el) => { el.textContent = fresh.email; });
  });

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

  function takeNotificationTarget(expectedTypes) {
    const acceptedTypes = Array.isArray(expectedTypes) ? expectedTypes : [expectedTypes];
    const url = new URL(window.location.href);
    const type = url.searchParams.get("highlightType");
    const id = url.searchParams.get("highlightId");
    if (!acceptedTypes.includes(type) || !id) return null;

    url.searchParams.delete("highlightType");
    url.searchParams.delete("highlightId");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    return { type, id };
  }

  function highlightNotification(element) {
    if (!element) return;
    element.classList.remove("notification-highlight");
    void element.offsetWidth;
    element.classList.add("notification-highlight");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
    window.setTimeout(() => element.classList.remove("notification-highlight"), 3500);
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
      ticks.databaseBackup = menu.dataset.databaseBackup === "true";
      return ticks;
    };

    // Marks the menu while nothing is ticked (CSS shows the "Restricted" tag / hint).
    const sync = (menu) => menu.toggleAttribute("data-empty", !Object.values(read(menu)).some(Boolean));

    /**
     * Markup for one menu. `access` is { key: boolean }. `id` must be unique on the page.
     * `owner` names the employee for screen readers; `hint` (optional) is a sentence shown under
     * the button while nothing is ticked — without it a small "Restricted" tag is shown instead.
     */
    function html(access, { id, owner = "", hint = "", inline = false } = {}) {
      const rows = ACCESS.map(({ key, label }) =>
        `<label class="access-menu__row"><span>${label}</span><input type="checkbox" data-access="${key}"${access && access[key] ? " checked" : ""}></label>`
      ).join("");
      const empty = !ACCESS.some(({ key }) => access && access[key]);
      if (inline) {
        // A plain checklist (used in the Register panel) so nothing floats over the Register button.
        return `
        <div class="access-menu access-menu--inline" data-access-menu data-database-backup="${access && access.databaseBackup ? "true" : "false"}"${empty ? " data-empty" : ""}>
          <div class="access-inline" role="group" aria-label="Workspace access">${rows}</div>
          ${hint ? `<p class="access-menu__hint">${escapeHtml(hint)}</p>` : ""}
        </div>`;
      }
      const buttonName = owner ? ` aria-label="Edit access for ${escapeHtml(owner)}"` : "";
      const groupName = owner ? `Workspace edit access for ${owner}` : "Workspace access";
      return `
        <div class="access-menu" data-access-menu data-database-backup="${access && access.databaseBackup ? "true" : "false"}"${empty ? " data-empty" : ""}>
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

  /* ---------- Idle sign-out ---------- */
  // The administrator picks the idle time in Settings (0 = never). Activity in ANY open tab keeps the
  // session alive; while the person is active the server is told every so often so it agrees.

  (() => {
    const auth = window.ColorwaysAuth;
    const KEY = "colorways.activity";
    let lastWrite = 0;
    let lastPing = Date.now();
    let touched = false;

    const stamp = () => {
      lastWrite = Date.now();
      try { localStorage.setItem(KEY, String(lastWrite)); } catch (_) { /* ignore */ }
    };
    const onActivity = () => {
      touched = true;
      if (Date.now() - lastWrite > 3000) stamp();
    };
    ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "click"].forEach((name) =>
      window.addEventListener(name, onActivity, { passive: true, capture: true }));
    stamp();

    function lastActive() {
      try { return Number(localStorage.getItem(KEY)) || lastWrite; } catch (_) { return lastWrite; }
    }

    function timeOut() {
      api.post("/auth/timeout", {}, { keepalive: true }).catch(() => {});
      auth.setNotice("idle");
      api.clearSession();
      window.location.replace("login.php");
    }

    setInterval(() => {
      const minutes = auth.sessionTimeout();
      if (!minutes) return;
      if (Date.now() - lastActive() > minutes * 60000) { timeOut(); return; }
      if (touched && Date.now() - lastPing > Math.min(60000, minutes * 20000)) {
        touched = false;
        lastPing = Date.now();
        auth.refresh();
      }
    }, 5000);
  })();

  /* ---------- Notification bell ---------- */

  let refreshNotifications = async () => {};

  (() => {
    const host = $("#bell-host");
    if (!host) return;
    host.innerHTML = `
      <button class="bell__btn" type="button" aria-label="Notifications" aria-haspopup="true" aria-expanded="false">${icon("bell", 18)}<span class="bell__count" hidden>0</span></button>
      <div class="bell__panel" hidden>
        <header class="bell__head"><strong>Notifications</strong><button class="text-btn" type="button" data-read-all>Mark all as Read</button></header>
        <div class="bell__tabs" role="group" aria-label="Notification filter">
          <button class="bell__tab" type="button" aria-pressed="true" data-notification-filter="all">Recent</button>
          <button class="bell__tab" type="button" aria-pressed="false" data-notification-filter="unread">Unread <span class="bell__tab-count" data-unread-count hidden>0</span></button>
        </div>
        <ul class="bell__list" role="list"></ul>
      </div>`;
    const button = $(".bell__btn", host);
    const badge = $(".bell__count", host);
    const panel = $(".bell__panel", host);
    const list = $(".bell__list", host);
    const unreadBadge = $("[data-unread-count]", host);
    const tabs = $$("[data-notification-filter]", host);
    let activeFilter = "all";
    let seenUnread = null;

    function ago(iso) {
      const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
      if (!Number.isFinite(seconds)) return "";
      if (seconds < 60) return "just now";
      if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
      if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
      return new Date(iso).toLocaleDateString();
    }

    function paint(data, announce = true) {
      const recent = data.notifications.slice(0, 10);
      const unreadNotifications = Array.isArray(data.unreadNotifications)
        ? data.unreadNotifications
        : recent.filter((notification) => !notification.read);
      badge.hidden = !data.unread;
      badge.textContent = data.unread > 99 ? "99+" : String(data.unread);
      unreadBadge.hidden = !data.unread;
      unreadBadge.textContent = data.unread > 99 ? "99+" : String(data.unread);
      tabs.forEach((tab) => tab.setAttribute("aria-pressed", String(tab.dataset.notificationFilter === activeFilter)));
      const visible = activeFilter === "unread" ? unreadNotifications : recent;
      list.innerHTML = visible.length
        ? visible.map((n) => `<li><a class="bell__item${n.read ? "" : " is-unread"}" data-notification-id="${escapeHtml(n.id)}" href="${escapeHtml(n.link || "#")}"><strong>${escapeHtml(n.title)}</strong>${n.message ? `<span>${escapeHtml(n.message)}</span>` : ""}<time>${escapeHtml(ago(n.createdAt))}</time></a></li>`).join("")
        : `<li class="bell__empty">${activeFilter === "unread" ? "You're all caught up." : "No notifications yet."}</li>`;
      if (announce && seenUnread !== null && data.unread > seenUnread) {
        const newest = recent.find((n) => !n.read);
        if (newest) toast(newest.title);
      }
      seenUnread = data.unread;
    }

    async function load(announce = true) {
      try { paint(await api.get("/notifications", { background: true }), announce); } catch (_) { /* offline: keep what is shown */ }
    }
    refreshNotifications = () => load(false);

    function setOpen(open) {
      panel.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
    }

    async function readAll() {
      try { await api.post("/notifications/read", {}); } catch (_) { return; }
      await load();
    }

    button.addEventListener("click", () => setOpen(panel.hidden));
    tabs.forEach((tab) => tab.addEventListener("click", () => {
      activeFilter = tab.dataset.notificationFilter;
      load(false);
    }));
    $("[data-read-all]", host).addEventListener("click", readAll);
    list.addEventListener("click", (event) => {
      const item = event.target.closest(".bell__item.is-unread");
      if (!item || !item.dataset.notificationId) return;
      item.classList.remove("is-unread");
      api.post("/notifications/read", { id: item.dataset.notificationId }, { keepalive: true })
        .then(() => load(false))
        .catch(() => load(false));
    });
    document.addEventListener("click", (event) => { if (!host.contains(event.target)) setOpen(false); });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") setOpen(false); });

    load();
    setInterval(() => { if (!document.hidden) load(); }, 5000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
  })();

  window.Colorways = Object.freeze({ $, $$, icon, hydrateIcons, escapeHtml, toast, confirm: confirmDialog, choose: choiceDialog, flash, takeNotificationTarget, highlightNotification, fieldError, api, reportError, refreshNotifications, ACCESS, WORKSPACES, canOpen, isAdmin, accessMenu, isPersonName, PERSON_NAME_ERROR });
})();