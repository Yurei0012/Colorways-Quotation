/* Colorways — light / dark theme.
   Load this in <head>, before the stylesheets paint, so a saved dark theme
   never flashes white. The dark colours live in app.css under
   :root[data-theme="dark"]. */
(() => {
  "use strict";

  const SESSION_KEY = "colorways.session";
  const accountKey = (() => {
    try {
      const session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
      const userId = session && session.user && session.user.id;
      return userId === undefined || userId === null ? "anonymous" : encodeURIComponent(String(userId));
    } catch (_) {
      return "anonymous";
    }
  })();
  const KEY = `colorways.theme.${accountKey}`;
  const root = document.documentElement;

  function read() {
    try { return localStorage.getItem(KEY) === "dark" ? "dark" : "light"; } catch (_) { return "light"; }
  }

  let current = read();

  function apply(mode) {
    current = mode;
    if (mode === "dark") root.setAttribute("data-theme", "dark");
    else root.removeAttribute("data-theme");
    window.dispatchEvent(new CustomEvent("colorways:theme", { detail: mode }));
  }

  /** Switches theme, remembers it for next time, and returns the mode now active. */
  function set(mode) {
    const next = mode === "dark" ? "dark" : "light";
    try { localStorage.setItem(KEY, next); } catch (_) { /* applies to this page only */ }
    apply(next);
    return next;
  }

  apply(current);

  // Keep other open tabs in step when the theme is changed in one of them.
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) apply(read());
  });

  window.ColorwaysTheme = Object.freeze({ get: () => current, set });
})();