/* Colorways — sign-in gate. Accounts live in the MySQL database behind the Flask server; this file only
   keeps the signed-in person's details for the current browser tab (sessionStorage) so a page can decide
   — before it paints — whether to show or bounce. The server re-checks every request, so this is a
   convenience, not the security.

   Pages mark themselves on <html>:
     data-protected          anyone signed in may open it
     data-role="admin"       the administrator only   (Employees, Log, Register, Archive)
     data-access="clients"   the administrator, or an employee ticked for that workspace
                             (quotation, inventory, saved, clients or settings) */
(() => {
  "use strict";

  const api = window.ColorwaysAPI;
  const NOTICE_KEY = "colorways.notice";
  const ACCESS_KEYS = ["quotation", "inventory", "saved", "clients", "settings"];
  const WORKSPACE_PAGES = [
    { key: "quotation", href: "quotation.html" },
    { key: "inventory", href: "inventory.html" },
    { key: "clients", href: "clients.html" },
    { key: "saved", href: "savedquotations.html" },
    { key: "settings", href: "settings.html" },
  ];
  const RESTRICTED_MESSAGE = "Your account is restricted to all access. Please contact an administrator.";

  const hasAnyAccess = (access) => ACCESS_KEYS.some((key) => access && access[key]);

  function normaliseAccess(raw) {
    const saved = raw && typeof raw === "object" ? raw : {};
    return Object.fromEntries(ACCESS_KEYS.map((key) => [key, Boolean(saved[key])]));
  }

  function cleanUser(user) {
    if (!user || typeof user !== "object") return null;
    return {
      id: String(user.id), role: user.role === "admin" ? "admin" : "employee", name: String(user.name || ""),
      email: String(user.email || ""), account: String(user.account || ""), access: normaliseAccess(user.access),
    };
  }

  /** The signed-in account (kept in this tab), or null. */
  function session() {
    const data = api.readSession();
    const user = data && cleanUser(data.user);
    if (!user) return null;
    if (user.role !== "admin" && !hasAnyAccess(user.access)) return null;
    return user;
  }

  /** Signs in against the server. Throws an Error (with .restricted for a no-access account). */
  async function signIn(account, password) {
    const data = await api.post("/auth/login", { account, password }, { anonymous: true });
    const user = cleanUser(data.user);
    if (!user || !api.writeSession({ token: data.token, user, at: Date.now() })) {
      throw new Error("Your browser is blocking session storage, so sign-in can't continue.");
    }
    return user;
  }

  /** Asks the server who this is and refreshes the cached copy. Resolves to the user or null. */
  async function refresh() {
    try {
      const data = await api.get("/auth/me");
      const current = api.readSession();
      const user = cleanUser(data.user);
      if (current && user) api.writeSession({ ...current, user });
      return user;
    } catch (_) {
      return null;
    }
  }

  function signOut() {
    if (api.readSession()) api.post("/auth/logout", {}, { keepalive: true }).catch(() => {});
    api.clearSession();
  }

  function homeFor(who) {
    const role = typeof who === "string" ? who : who && who.role;
    if (role === "admin") return "employees.html";
    if (!who || typeof who === "string") return "quotation.html";
    const first = WORKSPACE_PAGES.find((w) => who.access && who.access[w.key]);
    return first ? first.href : "index.html";
  }

  const pageFor = (key) => (WORKSPACE_PAGES.find((w) => w.key === key) || {}).href;

  function setNotice(kind) {
    try { sessionStorage.setItem(NOTICE_KEY, kind); } catch (_) { /* ignore */ }
  }

  function takeNotice() {
    try {
      const kind = sessionStorage.getItem(NOTICE_KEY);
      if (kind) sessionStorage.removeItem(NOTICE_KEY);
      return kind || "";
    } catch (_) {
      return "";
    }
  }

  const profile = () => {
    const me = session();
    return me ? { name: me.name, email: me.email } : { name: "", email: "" };
  };

  /** Saves a new name/email on the server. Resolves to the updated user. */
  async function updateProfile({ name, email }) {
    const data = await api.put("/profile", { name, email });
    const current = api.readSession();
    const user = cleanUser(data.user);
    if (current && user) api.writeSession({ ...current, user });
    return user;
  }

  async function changePassword(current, password) {
    const data = await api.post("/profile/password", { current, password });
    const stored = api.readSession();
    if (stored && data.token) api.writeSession({ ...stored, token: data.token });
  }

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
    const me = session();
    if (!me) {
      root.style.visibility = "hidden";
      api.clearSession();
      window.location.replace("index.html");
    } else if (!allowed(me, root)) {
      root.style.visibility = "hidden";
      window.location.replace(homeFor(me));
    }
  }

  window.ColorwaysAuth = Object.freeze({
    signIn, session, refresh, signOut, homeFor, pageFor, takeNotice, setNotice, profile, updateProfile, changePassword,
    accessKeys: Object.freeze(ACCESS_KEYS.slice()), normaliseAccess, RESTRICTED_MESSAGE,
  });
})();
