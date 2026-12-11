/* Colorways — sign-in gate. Accounts live in the MySQL database behind the Flask server; this file only
   keeps the signed-in person's details for the current browser tab (sessionStorage) so a page can decide
   — before it paints — whether to show or bounce. The server re-checks every request, so this is a
   convenience, not the security.

   Pages mark themselves on <html>:
     data-protected          anyone signed in may open it
     data-role="admin"       the administrator only   (Dashboard, Employees, Log, Register, Archive)
     data-access="clients"   the administrator, or an employee ticked for that workspace
                             (quotation, inventory, saved, clients or settings) */
(() => {
  "use strict";

  const api = window.ColorwaysAPI;
  const NOTICE_KEY = "colorways.notice";
  const ACCESS_KEYS = ["quotation", "inventory", "saved", "clients", "settings"];
  const WORKSPACE_PAGES = [
    { key: "quotation", href: "quotation.php" },
    { key: "inventory", href: "inventory.php" },
    { key: "clients", href: "clients.php" },
    { key: "saved", href: "savedquotations.php" },
    { key: "settings", href: "settings.php" },
  ];
  const RESTRICTED_MESSAGE = "Your account is restricted to all access. Please contact an administrator.";

  const hasAnyAccess = (access) => ACCESS_KEYS.some((key) => access && access[key]);

  function normaliseAccess(raw) {
    const saved = raw && typeof raw === "object" ? raw : {};
    return {
      ...Object.fromEntries(ACCESS_KEYS.map((key) => [key, Boolean(saved[key])])),
      databaseBackup: Boolean(saved.databaseBackup),
    };
  }

  function cleanUser(user) {
    if (!user || typeof user !== "object") return null;
    return {
      id: String(user.id), role: user.role === "admin" ? "admin" : "employee", name: String(user.name || ""),
      email: String(user.email || ""), account: String(user.account || ""), access: normaliseAccess(user.access),
      mustChange: Boolean(user.mustChange),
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

  function saveSignedInSession(data) {
    const user = cleanUser(data.user);
    if (!user || !api.writeSession({ token: data.token, user, settings: data.settings || {}, at: Date.now() })) {
      throw new Error("Your browser is blocking session storage, so sign-in can't continue.");
    }
    return user;
  }

  /** Verifies credentials and either returns an email-code challenge or completes a trusted login. */
  async function signIn(account, password, trustedDevice = "") {
    const data = await api.post("/auth/login", { account, password, trustedDevice }, { anonymous: true });
    if (data.codeRequired) return { codeRequired: true, sentTo: data.sentTo, resendAfter: data.resendAfter };
    return { user: saveSignedInSession(data) };
  }

  async function verifySignIn(account, code, rememberDevice) {
    const data = await api.post("/auth/login/verify", { account, code, rememberDevice }, { anonymous: true });
    return { user: saveSignedInSession(data), trustedDeviceToken: data.trustedDeviceToken || "" };
  }

  /** Asks the server who this is and refreshes the cached copy. Resolves to the user or null. */
  async function refresh() {
    try {
      const data = await api.get("/auth/me");
      const current = api.readSession();
      const user = cleanUser(data.user);
      if (current && user) api.writeSession({ ...current, user, settings: data.settings || current.settings || {} });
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
    if (who && who.mustChange) return "change-password.php";
    if (role === "admin") return "dashboard.php";
    if (!who || typeof who === "string") return "quotation.php";
    const first = WORKSPACE_PAGES.find((w) => who.access && who.access[w.key]);
    return first ? first.href : "login.php";
  }

  const pageFor = (key) => (WORKSPACE_PAGES.find((w) => w.key === key) || {}).href;

  /** Admin-chosen idle timeout in minutes (0 = never), as last reported by the server. */
  function sessionTimeout() {
    const data = api.readSession();
    const minutes = data && data.settings ? Number(data.settings.sessionTimeout) : 0;
    return Number.isFinite(minutes) && minutes > 0 ? minutes : 0;
  }

  function setSessionTimeout(minutes) {
    const data = api.readSession();
    if (data) api.writeSession({ ...data, settings: { ...(data.settings || {}), sessionTimeout: minutes } });
  }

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
  async function updateProfile({ name, email, code }) {
    const data = await api.put("/profile", { name, email, code });
    const current = api.readSession();
    const user = cleanUser(data.user);
    if (current && user) api.writeSession({ ...current, user });
    return user;
  }

  async function changePassword(current, password, code) {
    const data = await api.post("/profile/password", { current, password, ...(code ? { code } : {}) });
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
    const onChangePage = root.hasAttribute("data-must-change-page");
    if (!me) {
      root.style.visibility = "hidden";
      api.clearSession();
      window.location.replace("login.php");
    } else if (me.mustChange && !onChangePage) {
      root.style.visibility = "hidden";
      window.location.replace("change-password.php");
    } else if (!me.mustChange && onChangePage) {
      root.style.visibility = "hidden";
      window.location.replace(homeFor(me));
    } else if (!allowed(me, root)) {
      root.style.visibility = "hidden";
      window.location.replace(homeFor(me));
    }
  }

  window.ColorwaysAuth = Object.freeze({
    signIn, verifySignIn, session, refresh, signOut, sessionTimeout, setSessionTimeout, homeFor, pageFor, takeNotice, setNotice, profile, updateProfile, changePassword,
    accessKeys: Object.freeze(ACCESS_KEYS.slice()), normaliseAccess, RESTRICTED_MESSAGE,
  });
})();