/* Loads persisted app data before page modules and mirrors their local storage writes to MySQL. */
(() => {
  "use strict";

  const KEYS = [
    "colorways.employees",
    "colorways.logs",
    "colorways.clients.v2",
    "colorways.inventory",
    "colorways.suppliers",
    "colorways.quotations",
    "colorways.quotation.presets",
    "colorways.products",
    "colorways.pdfFooter",
  ];
  const storage = window.localStorage;
  const nativeSet = Storage.prototype.setItem;
  const nativeRemove = Storage.prototype.removeItem;
  let active = false;
  let writeQueue = Promise.resolve();
  const pendingWrites = new Set();
  let errorShown = false;

  function showError(message) {
    console.error(message);
    if (errorShown) return;
    errorShown = true;
    const notice = document.createElement("div");
    notice.setAttribute("role", "alert");
    notice.style.cssText = "position:fixed;z-index:99999;inset:12px 12px auto;padding:14px 18px;background:#8b1e1e;color:white;border-radius:8px;font:14px/1.5 sans-serif;box-shadow:0 4px 18px #0004";
    notice.textContent = message;
    document.body.append(notice);
  }

  async function persist(key, value) {
    const response = await fetch(`/api/state/${encodeURIComponent(key)}`, {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Could not save ${key}.`);
  }

  window.ColorwaysBackend = {
    ready: (async () => {
      try {
        const authResponse = await fetch("/api/auth/me", { credentials: "same-origin" });
        if (!authResponse.ok) {
          sessionStorage.removeItem("colorways.serverSession");
          if (authResponse.status === 401) window.location.replace("index.html");
          throw new Error("Your sign-in has expired. Sign in again to continue.");
        }
        const identity = await authResponse.json();
        sessionStorage.setItem("colorways.serverSession", JSON.stringify(identity));

        const response = await fetch("/api/state", { credentials: "same-origin" });
        const state = await response.json();
        if (!response.ok) throw new Error(state.error || "Could not load saved application data.");

        KEYS.forEach((key) => {
          if (Object.prototype.hasOwnProperty.call(state, key)) {
            nativeSet.call(storage, key, JSON.stringify(state[key]));
          } else {
            nativeRemove.call(storage, key);
          }
        });

        Storage.prototype.setItem = function (key, value) {
          nativeSet.call(this, key, value);
          if (active && this === storage && KEYS.includes(String(key))) {
            let parsed;
            try {
              parsed = JSON.parse(value);
            } catch (error) {
              showError(`Could not save ${key}: application data was not valid JSON.`);
              return;
            }
            const pendingWrite = writeQueue.then(() => persist(String(key), parsed));
            pendingWrites.add(pendingWrite);
            pendingWrite.then(
              () => pendingWrites.delete(pendingWrite),
              () => pendingWrites.delete(pendingWrite),
            );
            writeQueue = pendingWrite.catch((error) => {
              showError(`Data was not saved to the database: ${error.message}`);
            });
          }
        };
        Storage.prototype.removeItem = function (key) {
          nativeRemove.call(this, key);
          if (active && this === storage && KEYS.includes(String(key))) {
            const pendingWrite = writeQueue.then(() => persist(String(key), null));
            pendingWrites.add(pendingWrite);
            pendingWrite.then(
              () => pendingWrites.delete(pendingWrite),
              () => pendingWrites.delete(pendingWrite),
            );
            writeQueue = pendingWrite.catch((error) => {
              showError(`Data was not saved to the database: ${error.message}`);
            });
          }
        };
        active = true;
        return true;
      } catch (error) {
        showError(error.message || "Could not connect to the Colorways backend.");
        return false;
      }
    })(),
    async flush() {
      const writes = [...pendingWrites];
      const results = await Promise.allSettled(writes);
      const failedWrite = results.find((result) => result.status === "rejected");
      if (failedWrite) throw failedWrite.reason;
    },
  };
})();
