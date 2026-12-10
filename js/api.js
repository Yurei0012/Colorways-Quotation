/* Colorways — talks to the Flask backend. Loaded before auth.js on every page.

   Where the API lives:
     • page opened from Flask itself (http://127.0.0.1:5001/...)  -> same address
     • page opened with VS Code "Go Live" (http://127.0.0.1:5500) -> http://127.0.0.1:5001
   To use another address, set  window.COLORWAYS_API = "http://host:port"  before this file loads. */
(() => {
  "use strict";

  const SESSION_KEY = "colorways.session";
  const NOTICE_KEY = "colorways.notice";
  const API_PORT = 5001;

  const base = (() => {
    if (window.COLORWAYS_API) return String(window.COLORWAYS_API).replace(/\/+$/, "");
    if (location.protocol === "file:") return `http://127.0.0.1:${API_PORT}`;
    if (String(location.port) === String(API_PORT)) return "";
    return `${location.protocol}//${location.hostname || "127.0.0.1"}:${API_PORT}`;
  })();

  function readSession() {
    try {
      const data = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
      return data && typeof data === "object" && data.token && data.user ? data : null;
    } catch (_) {
      return null;
    }
  }

  function writeSession(data) {
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(data)); return true; } catch (_) { return false; }
  }

  function clearSession() {
    try { sessionStorage.removeItem(SESSION_KEY); } catch (_) { /* ignore */ }
  }

  function leave(notice) {
    clearSession();
    if (notice) { try { sessionStorage.setItem(NOTICE_KEY, notice); } catch (_) { /* ignore */ } }
    const onPublicPage = /(login|forgot-password)\.php$|index\.html$/.test(location.pathname);
    if (!onPublicPage) location.replace("login.php");
  }

  class ApiError extends Error {
    constructor(message, status, data) {
      super(message);
      this.name = "ApiError";
      this.status = status || 0;
      this.data = data || {};
      this.restricted = Boolean(this.data.restricted);
      this.network = !status;
    }
  }

  async function request(method, path, payload, options = {}) {
    const headers = { Accept: "application/json" };
    const session = readSession();
    if (session && !options.anonymous) headers.Authorization = `Bearer ${session.token}`;
    if (options.background) headers["X-Background"] = "1";   // polling: must not count as activity (idle timeout)
    if (options.idempotencyKey) headers["X-Idempotency-Key"] = String(options.idempotencyKey);
    if (payload !== undefined) headers["Content-Type"] = "application/json";

    let response;
    try {
      response = await fetch(`${base}/api${path}`, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload), keepalive: Boolean(options.keepalive) });
    } catch (_) {
      throw new ApiError("Can't reach the Colorways server. Start it with “python app.py” in the backend folder, then try again.", 0);
    }

    let data = {};
    try { data = await response.json(); } catch (_) { /* empty or non-JSON body */ }
    if (!response.ok) {
      const error = new ApiError(data.error || `The server returned an error (${response.status}).`, response.status, data);
      if (!options.anonymous) {
        if (response.status === 401) { leave(data.idle ? "idle" : ""); }
        else if (response.status === 403 && error.restricted) { leave("restricted"); }
        else if (response.status === 403 && data.mustChange && !/change-password\.php$/.test(location.pathname)) { location.replace("change-password.php"); }
      }
      throw error;
    }
    return data;
  }

  /** Fetches a file (PDF) with the login token and saves it. Resolves to the file name used. */
  async function download(method, path, payload, fallbackName, saveAs = false) {
    const session = readSession();
    const headers = { Accept: "application/pdf,application/json" };
    if (session) headers.Authorization = `Bearer ${session.token}`;
    if (payload !== undefined) headers["Content-Type"] = "application/json";
    let fileHandle;
    if (saveAs && window.showSaveFilePicker) {
      fileHandle = await window.showSaveFilePicker({
        suggestedName: fallbackName,
        types: [{ description: "SQL database backup", accept: { "application/sql": [".sql"] } }],
      });
    }

    let response;
    try {
      response = await fetch(`${base}/api${path}`, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload) });
    } catch (_) {
      throw new ApiError("Can't reach the Colorways server. Start it with “python app.py” in the backend folder, then try again.", 0);
    }
    if (!response.ok) {
      let data = {};
      try { data = await response.json(); } catch (_) { /* not JSON */ }
      if (response.status === 401) leave(data.idle ? "idle" : "");
      throw new ApiError(data.error || `The server returned an error (${response.status}).`, response.status, data);
    }
    const match = /filename="?([^";]+)"?/i.exec(response.headers.get("Content-Disposition") || "");
    const name = match ? match[1] : fallbackName;
    const blob = await response.blob();
    if (fileHandle) {
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      return name;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return name;
  }

  window.ColorwaysAPI = Object.freeze({
    download,
    base,
    get: (path, options) => request("GET", path, undefined, options),
    post: (path, body, options) => request("POST", path, body === undefined ? {} : body, options),
    put: (path, body) => request("PUT", path, body === undefined ? {} : body),
    patch: (path, body) => request("PATCH", path, body === undefined ? {} : body),
    del: (path) => request("DELETE", path),
    idempotencyKey: () => {
      if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
      return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    },
    readSession, writeSession, clearSession, ApiError,
  });
})();