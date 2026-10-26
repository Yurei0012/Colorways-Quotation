/* Shared MySQL-backed client API and one-time browser-data migration. */
(() => {
  "use strict";

  const STORAGE_KEY = "colorways.clients.v2";
  const MIGRATION_KEY = "colorways.clients.mysql-migrated";

  async function request(path = "", options = {}) {
    const response = await fetch(`/api/clients${path}`, {
      ...options,
      cache: "no-store",
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });
    let result = {};
    try {
      result = await response.json();
    } catch (error) {
      console.error("The clients API returned an invalid response.", error);
      throw new Error("The server returned an invalid client response.");
    }
    if (!response.ok) {
      const error = new Error(result.error || `Client request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function writeCache(clients) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clients));
    } catch (error) {
      console.error("Could not refresh the client browser cache.", error);
      window.Colorways?.toast("Clients are saved on the server, but the local client cache could not be refreshed.", 4500);
    }
  }

  async function migrateLegacyClients(clients) {
    const markMigrated = () => {
      try {
        localStorage.setItem(MIGRATION_KEY, "true");
      } catch (error) {
        console.error("Could not mark the client migration as complete.", error);
      }
    };
    let migrationComplete = false;
    try {
      migrationComplete = localStorage.getItem(MIGRATION_KEY) === "true";
    } catch (error) {
      console.error("Could not check client migration state.", error);
    }
    if (migrationComplete || clients.length) {
      markMigrated();
      return clients;
    }

    let legacy = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      legacy = Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      console.error("Could not read existing browser clients for migration.", error);
      window.Colorways?.toast("Existing browser clients could not be imported. Database clients are still available.", 5000);
      return clients;
    }

    try {
      const result = await request("/import", {
        method: "POST",
        body: JSON.stringify({ clients: legacy }),
      });
      markMigrated();
      return result.clients;
    } catch (error) {
      if (error.status === 409) {
        markMigrated();
        return (await request()).clients;
      }
      throw error;
    }
  }

  async function list() {
    let { clients } = await request();
    clients = await migrateLegacyClients(clients);
    writeCache(clients);
    return clients;
  }

  async function create(client) {
    const { client: saved } = await request("", {
      method: "POST",
      body: JSON.stringify(client),
    });
    const clients = readCache().filter((record) => String(record.id) !== String(saved.id));
    clients.push(saved);
    writeCache(clients);
    return saved;
  }

  async function update(client) {
    const { client: saved } = await request(`/${encodeURIComponent(client.id)}`, {
      method: "PUT",
      body: JSON.stringify(client),
    });
    const clients = readCache().filter((record) => String(record.id) !== String(saved.id));
    clients.push(saved);
    writeCache(clients);
    return saved;
  }

  async function remove(id) {
    await request(`/${encodeURIComponent(id)}`, { method: "DELETE" });
    writeCache(readCache().filter((record) => String(record.id) !== String(id)));
  }

  async function restore(id, archivedRecord) {
    try {
      await request(`/${encodeURIComponent(id)}/restore`, { method: "POST" });
    } catch (error) {
      if (error.status !== 404) throw error;
      const existing = (await list()).find((record) => String(record.id) === String(id));
      if (existing) return existing;
      return create(archivedRecord);
    }
    const clients = await list();
    return clients.find((record) => String(record.id) === String(id)) || archivedRecord;
  }

  async function permanentlyRemove(id) {
    try {
      await request(`/${encodeURIComponent(id)}/permanent`, { method: "DELETE" });
    } catch (error) {
      if (error.status !== 404) throw error;
    }
    writeCache(readCache().filter((record) => String(record.id) !== String(id)));
  }

  function readCache() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(value) ? value : [];
    } catch (error) {
      console.error("Could not read the client browser cache.", error);
      return [];
    }
  }

  window.ColorwaysClientApi = { list, create, update, remove, restore, permanentlyRemove };
})();
