/* Authentication state is provided by Flask's HTTP-only session cookie. */
(() => {
  "use strict";

  const ACCESS_KEYS = ["quotation", "inventory", "saved", "clients", "settings"];
  const PAGES = { quotation: "quotation.html", inventory: "inventory.html", clients: "clients.html", saved: "savedquotations.html", settings: "settings.html" };
  const RESTRICTED_MESSAGE = "Your account is restricted to all access. Please contact an administrator.";
  let current = window.__COLORWAYS_USER__ || null;

  function normaliseAccess(raw) {
    const value = raw && typeof raw === "object" ? raw : {};
    return Object.fromEntries(ACCESS_KEYS.map((key) => [key, value[key] === true]));
  }
  function homeFor(who) {
    const role = typeof who === "string" ? who : who && who.role;
    if (role === "admin") return "employees.html";
    const access = who && typeof who === "object" ? normaliseAccess(who.access) : {};
    return PAGES[ACCESS_KEYS.find((key) => access[key])] || "index.html";
  }
  function start(identity) {
    if (!identity || !identity.id || (identity.role === "employee" && !ACCESS_KEYS.some((key) => identity.access && identity.access[key]))) return false;
    current = { ...identity, access: normaliseAccess(identity.access) };
    return true;
  }
  async function signOut() {
    try { await fetch("/api/auth/logout", { method: "POST" }); } catch (_) { /* the server cookie expires with the session */ }
    current = null;
  }
  async function refreshSession() {
    try {
      const response = await fetch("/api/auth/session");
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.user) {
        return { ok: false, error: data.error || "Couldn't load your account details." };
      }
      current = { ...data.user, access: normaliseAccess(data.user.access) };
      return { ok: true, user: current };
    } catch (_) {
      return { ok: false, error: "The server couldn't be reached." };
    }
  }
  async function updateProfile({ name, email }) {
    try {
      const response = await fetch("/api/auth/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, email }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return { ok: false, error: data.error || "Couldn't save your profile." };
      current = data.user;
      return { ok: true, user: current };
    } catch (_) { return { ok: false, error: "The server couldn't be reached." }; }
  }
  async function changePassword(currentPassword, newPassword) {
    try {
      const response = await fetch("/api/auth/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword, newPassword }) });
      const data = await response.json().catch(() => ({}));
      return { ok: response.ok, error: data.error || "Couldn't change your password." };
    } catch (_) { return { ok: false, error: "The server couldn't be reached." }; }
  }

  const api = {
    session: () => current,
    start,
    signOut,
    refreshSession,
    homeFor,
    pageFor: (key) => PAGES[key] || "",
    profile: () => current ? { name: current.name || "", email: current.email || "" } : { name: "", email: "" },
    updateProfile,
    changePassword,
    emailInUse: () => false,
    emailTaken: () => false,
    takeNotice: () => "",
    normaliseAccess,
    accessKeys: Object.freeze(ACCESS_KEYS.slice()),
    RESTRICTED_MESSAGE,
  };

  const root = document.documentElement;
  if (root.hasAttribute("data-protected")) {
    if (!current) {
      root.style.visibility = "hidden";
      window.location.replace("index.html");
    } else {
      const role = root.getAttribute("data-role");
      const access = root.getAttribute("data-access");
      if ((role && current.role !== role) || (access && current.role !== "admin" && !current.access[access])) {
        root.style.visibility = "hidden";
        window.location.replace(homeFor(current));
      }
    }
  }
  window.ColorwaysAuth = Object.freeze(api);
})();
