/* Shared MySQL-backed quotation API and one-time browser-data migration. */
(() => {
  "use strict";

  const STORAGE_KEY = "colorways.quotations";
  const MIGRATION_KEY = "colorways.quotations.mysql-migrated";

  async function request(path = "", options = {}) {
    const response = await fetch(`/api/quotations${path}`, {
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
      console.error("The quotations API returned an invalid response.", error);
      throw new Error("The server returned an invalid quotation response.");
    }
    if (!response.ok) {
      const error = new Error(result.error || `Quotation request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function writeCache(quotations) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(quotations));
    } catch (error) {
      console.error("Could not refresh the quotation browser cache.", error);
      window.Colorways?.toast("Quotations are saved on the server, but the local quotation cache could not be refreshed.", 4500);
    }
  }

  async function migrateLegacyQuotations(quotations) {
    let legacy;
    try {
      if (localStorage.getItem(MIGRATION_KEY) === "true") return quotations;
      const raw = localStorage.getItem(STORAGE_KEY);
      legacy = raw ? JSON.parse(raw) : [];
    } catch (error) {
      console.error("Could not read existing browser quotations for migration.", error);
      window.Colorways?.toast("Existing browser quotations could not be imported. Your database quotations are still available.", 5000);
      return quotations;
    }
    if (!Array.isArray(legacy)) legacy = [];

    const existingIds = new Set(quotations.map((quotation) => String(quotation.id)));
    const existingNumbers = new Set(quotations.map((quotation) => String(quotation.quotationNo)));
    let skipped = 0;
    for (const quotation of legacy) {
      if (!quotation || typeof quotation !== "object" || String(quotation.id || "").startsWith("sample-quotation-")) continue;
      const id = String(quotation.id || "");
      const number = String(quotation.quotationNo || quotation.number || quotation.quotationNumber || quotation.quotation_number || quotation.quoteNumber || quotation.quote_number || "");
      const items = Array.isArray(quotation.items)
        ? quotation.items.filter((item) => item && typeof item === "object")
        : [];
      const status = ["Not Ordered", "Ordered", "Sent", "Pending"].includes(quotation.status)
        ? quotation.status
        : "Not Ordered";
      const suppliedTotal = Number(quotation.total ?? quotation.totalAmount);
      const total = Number.isFinite(suppliedTotal)
        ? suppliedTotal
        : items.reduce((sum, item) => sum + (Number(item.qty ?? item.quantity) || 0) * (Number(item.unitPrice ?? item.price) || 0), 0);
      if (
        !id || id.length > 64 || !number || number.length > 32
        || !items.length || items.length > 1000 || !Number.isFinite(total) || total < 0
        || existingIds.has(id) || existingNumbers.has(number)
      ) {
        skipped += 1;
        continue;
      }
      const migrated = { ...quotation, id, quotationNo: number, status, total, items };
      let result;
      try {
        result = await request("", { method: "POST", body: JSON.stringify(migrated) });
      } catch (error) {
        if (error.status !== 409) throw error;
        console.warn(`Skipped legacy quotation ${number}; its ID or number already exists in MySQL.`);
        skipped += 1;
        continue;
      }
      existingIds.add(String(result.quotation.id));
      existingNumbers.add(String(result.quotation.quotationNo));
      quotations.push(result.quotation);
    }
    try {
      localStorage.setItem(MIGRATION_KEY, "true");
    } catch (error) {
      console.error("Could not mark the browser quotation migration as complete.", error);
    }
    if (skipped) {
      window.Colorways?.toast(`${skipped} existing quotation${skipped === 1 ? "" : "s"} could not be imported because they were incomplete or duplicated.`, 5000);
    }
    return quotations;
  }

  async function list() {
    let { quotations } = await request();
    quotations = await migrateLegacyQuotations(quotations);
    if (quotations.length) {
      quotations = (await request()).quotations;
    }
    writeCache(quotations);
    return quotations;
  }

  async function create(quotation) {
    const { quotation: saved } = await request("", { method: "POST", body: JSON.stringify(quotation) });
    const quotations = readCache();
    quotations.push(saved);
    writeCache(quotations);
    return saved;
  }

  async function update(quotation) {
    const { quotation: saved } = await request(`/${encodeURIComponent(quotation.id)}`, {
      method: "PUT",
      body: JSON.stringify(quotation),
    });
    const quotations = readCache().filter((record) => String(record.id) !== String(saved.id));
    quotations.push(saved);
    writeCache(quotations);
    return saved;
  }

  async function updateDetails(quotation) {
    const updates = { status: quotation.status };
    if (Object.prototype.hasOwnProperty.call(quotation, "revisionRequest")) updates.revisionRequest = quotation.revisionRequest;
    const { quotation: saved } = await request(`/${encodeURIComponent(quotation.id)}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    });
    const quotations = readCache().filter((record) => String(record.id) !== String(saved.id));
    quotations.push(saved);
    writeCache(quotations);
    return saved;
  }

  async function remove(id) {
    await request(`/${encodeURIComponent(id)}`, { method: "DELETE" });
    writeCache(readCache().filter((record) => String(record.id) !== String(id)));
  }

  function readCache() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(value) ? value : [];
    } catch (error) {
      console.error("Could not read the quotation browser cache.", error);
      return [];
    }
  }

  window.ColorwaysQuotationApi = { list, create, update, updateDetails, remove };
})();
