/* MySQL-backed inventory and supplier API shared by Inventory and Quotation. */
(() => {
  "use strict";

  const ITEMS_KEY = "colorways.inventory";
  const SUPPLIERS_KEY = "colorways.suppliers";

  async function request(path = "", options = {}) {
    const response = await fetch(`/api/inventory${path}`, {
      ...options,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });
    let result = {};
    try {
      result = await response.json();
    } catch (error) {
      console.error("The inventory API returned an invalid response.", error);
      throw new Error("The server returned an invalid inventory response.");
    }
    if (!response.ok) {
      const error = new Error(result.error || `Inventory request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function cache(inventory) {
    try {
      localStorage.setItem(ITEMS_KEY, JSON.stringify(inventory.items));
      localStorage.setItem(SUPPLIERS_KEY, JSON.stringify(inventory.suppliers));
    } catch (error) {
      console.error("Could not refresh the local inventory cache.", error);
      window.Colorways?.toast("Inventory is saved to the database, but this browser cache could not be refreshed.", 4500);
    }
  }

  async function list() {
    const inventory = await request();
    if (inventory.items.length) cache(inventory);
    return inventory;
  }

  async function loadForInventory(legacy) {
    let inventory = await request();
    if (!inventory.items.length) {
      try {
        inventory = await request("/import", { method: "POST", body: JSON.stringify(legacy) });
      } catch (error) {
        if (error.status !== 409) throw error;
        inventory = await request();
      }
    }
    cache(inventory);
    return inventory;
  }

  async function save(inventory) {
    const saved = await request("", { method: "PUT", body: JSON.stringify(inventory) });
    cache(saved);
    return saved;
  }

  async function importIfEmpty(inventory) {
    const saved = await request("/import", { method: "POST", body: JSON.stringify(inventory) });
    cache(saved);
    return saved;
  }

  window.ColorwaysInventoryApi = { list, loadForInventory, save, importIfEmpty };
})();
