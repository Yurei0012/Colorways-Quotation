(async () => {
  "use strict";

  if (!(await window.ColorwaysBackend.ready)) return;
  const { $, escapeHtml, toast } = window.Colorways;
  const rows = $("#archive-rows");
  const count = $("#archive-count");
  const collectionNames = {
    clients: "Client",
    employees: "Employee",
    inventory: "Inventory item",
    logs: "Activity log",
    products: "Product",
    quotations: "Quotation",
    quotation_presets: "Quotation preset",
    suppliers: "Supplier",
  };

  function summary(record) {
    const value = record.payload || {};
    return value.name || value.company || value.quotationNo || value.sku || value.activity || value.id || record.record_id;
  }

  async function load() {
    const response = await fetch("/api/archive", { credentials: "same-origin" });
    const records = await response.json();
    if (!response.ok) throw new Error(records.error || "Could not load the archive.");
    count.textContent = `${records.length} record${records.length === 1 ? "" : "s"}`;
    rows.innerHTML = records.length
      ? records.map((record) => `
        <tr data-id="${record.id}">
          <td>${escapeHtml(collectionNames[record.collection_name] || record.collection_name)}</td>
          <td>${escapeHtml(String(summary(record)))}</td>
          <td>${escapeHtml(new Date(record.deleted_at).toLocaleString())}</td>
          <td><div class="row-actions">
            <button class="text-btn text-btn--save" type="button" data-action="restore">Restore</button>
            <button class="text-btn text-btn--delete" type="button" data-action="delete">Hard delete</button>
          </div></td>
        </tr>`).join("")
      : '<tr><td class="empty" colspan="4">The archive is empty.</td></tr>';
  }

  rows.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const row = button.closest("tr");
    const action = button.dataset.action;
    if (action === "delete" && !window.confirm("Permanently delete this archived record? This cannot be undone.")) return;
    button.disabled = true;
    try {
      const response = await fetch(
        action === "restore" ? `/api/archive/${row.dataset.id}/restore` : `/api/archive/${row.dataset.id}`,
        { method: action === "restore" ? "POST" : "DELETE", credentials: "same-origin" },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Archive action failed.");
      toast(action === "restore" ? "Record restored." : "Record permanently deleted.");
      await load();
    } catch (error) {
      button.disabled = false;
      toast(error.message || "Archive action failed.", 4500);
    }
  });

  try {
    await load();
  } catch (error) {
    rows.innerHTML = `<tr><td class="empty" colspan="4">${escapeHtml(error.message)}</td></tr>`;
    toast(error.message || "Could not load the archive.", 4500);
  }
})();
