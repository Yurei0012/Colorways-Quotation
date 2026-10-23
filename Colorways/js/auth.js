/* Client-side session display only; the server validates every protected API request. */
(() => {
  "use strict";

  const SESSION_KEY = "colorways.serverSession";
  const ACCESS_KEYS = ["quotation", "inventory", "saved", "clients", "settings"];
  const session = () => {
    try {
      const value = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
      return value && value.role === "admin" ? value : null;
    } catch (error) {
      console.error("Could not read the signed-in session.", error);
      return null;
    }
  };

  const pageFor = (key) => ({
    quotation: "quotation.html",
    inventory: "inventory.html",
    clients: "clients.html",
    saved: "savedquotations.html",
    settings: "settings.html",
  })[key] || "quotation.html";

  const api = {
    RESTRICTED_MESSAGE: "",
    accessKeys: ACCESS_KEYS,
    normaliseAccess: () => Object.fromEntries(ACCESS_KEYS.map((key) => [key, true])),
    session,
    start(identity) {
      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(identity));
        return true;
      } catch (error) {
        console.error("Could not save the signed-in session.", error);
        return false;
      }
    },
    signOut() {
      sessionStorage.removeItem(SESSION_KEY);
      fetch("/api/auth/logout", { method: "POST", credentials: "same-origin", keepalive: true })
        .catch((error) => console.error("Could not sign out on the server.", error));
    },
    pageFor,
    homeFor: () => "quotation.html",
    takeNotice: () => "",
    profile: () => {
      const current = session();
      return { name: current?.name || "Admin", email: current?.email || "" };
    },
    emailInUse: () => false,
    async updateProfile(profile) {
      const response = await fetch("/api/auth/profile", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Couldn't save profile.");
      const current = session();
      if (current) api.start({ ...current, ...result });
      return true;
    },
    async setPassword(currentPassword, newPassword) {
      const response = await fetch("/api/auth/password", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Couldn't change password.");
      return true;
    },
  };
  window.ColorwaysAuth = Object.freeze(api);

  const root = document.documentElement;
  const current = session();
  if (root.hasAttribute("data-protected") && !current) {
    window.location.replace("index.html");
    return;
  }
  if (current && !root.hasAttribute("data-protected") && location.pathname.endsWith("/index.html")) {
    window.location.replace(api.homeFor(current));
  }
})();
