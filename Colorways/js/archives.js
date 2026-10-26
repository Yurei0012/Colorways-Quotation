/* Archives page — search recently deleted workspace records. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return;
  const { $, escapeHtml, toast, store } = app;

  const tbody = $("#archive-rows");
  const search = $("#search");
  const count = $("#count");
  let query = "";

  async function restoreEntry(entry) {
    try {
      const ok = await app.store.restoreArchive(entry);
      if (!ok) {
        toast("This archive entry can't be restored automatically.");
        return;
      }
      render();
      toast(`${entry.type} was rolled back.`);
    } catch (error) {
      toast("Couldn't roll back this archive entry.", 4500);
    }
  }

  async function deleteEntry(entry) {
    const label = (entry.record && (entry.record.name || entry.record.company || entry.record.quotationNo || entry.type)) || entry.type;
    const confirmed = window.confirm(`Delete this archived ${entry.type.toLowerCase()} permanently?`);
    if (!confirmed) return;
    if (entry.type === "Client" && window.ColorwaysClientApi) {
      try {
        await window.ColorwaysClientApi.permanentlyRemove(entry.record.id);
      } catch (error) {
        console.error("Could not permanently remove the archived client.", error);
        toast(error.message || "Archived client could not be permanently deleted.", 4500);
        return;
      }
    }
    const removed = app.store.archives.filter((item) => item.id !== entry.id);
    app.store.archives.splice(0, app.store.archives.length, ...removed);
    localStorage.setItem("colorways.archives", JSON.stringify(app.store.archives));
    render();
    toast(`${label} was permanently deleted.`);
  }

  function summary(entry) {
    const record = entry.record || {};
    switch (entry.type) {
      case "Employee":
        return {
          name: record.name || "Employee",
          details: [record.email, app.ACCESS.filter(({ key }) => record.access && record.access[key]).map(({ label }) => label).join(", ")].filter(Boolean).join(" · "),
        };
      case "Inventory":
        return {
          name: record.name || "Inventory item",
          details: [record.sku, record.category, record.stock != null ? `Stock: ${record.stock} ${record.uom || ""}`.trim() : ""].filter(Boolean).join(" · "),
        };
      case "Client":
        return {
          name: record.name || "Client",
          details: [record.company, record.clientId ? `Client ID ${record.clientId}` : "", record.mobile].filter(Boolean).join(" · "),
        };
      case "Quotation":
        return {
          name: `QT-${record.quotationNo || record.number || "—"}`,
          details: [record.company || record.client, record.total != null ? `Total: ₱${Number(record.total).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "", record.status].filter(Boolean).join(" · "),
        };
      case "Quotation Item":
        return {
          name: record.name || "Quotation item",
          details: [
            record.sku,
            `Qty: ${record.qty} ${record.uom || ""}`.trim(),
            record.unitPrice != null ? `₱${Number(record.unitPrice).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} each` : "",
            record.company || record.client ? `For ${record.company || record.client}` : "",
          ].filter(Boolean).join(" · "),
        };
      case "Quotation Preset":
        return {
          name: record.name || "Quotation preset",
          details: `${Array.isArray(record.items) ? record.items.length : 0} saved items`,
        };
      default:
        return { name: record.name || "Archived record", details: "" };
    }
  }

  function render() {
    const q = query.trim().toLowerCase();
    const list = store.archives.filter((entry) => {
      const item = summary(entry);
      return !q || `${entry.type} ${item.name} ${item.details}`.toLowerCase().includes(q);
    }).sort((a, b) => new Date(b.archivedAt).getTime() - new Date(a.archivedAt).getTime());

    if (list.length) {
      tbody.innerHTML = list.map((entry) => {
        const item = summary(entry);
        const deletedAt = entry.archivedAt ? new Date(entry.archivedAt) : null;
        const date = deletedAt && !Number.isNaN(deletedAt.getTime())
          ? deletedAt.toLocaleString()
          : "—";
        return `
          <tr data-id="${escapeHtml(entry.id)}">
            <td>${escapeHtml(entry.type || "Other")}</td>
            <td class="cell-name">${escapeHtml(item.name)}</td>
            <td>${escapeHtml(item.details || "—")}</td>
            <td>${escapeHtml(date)}</td>
            <td>
              <div class="row-actions">
                <button class="text-btn text-btn--undo" type="button" data-action="restore" data-id="${escapeHtml(entry.id)}" aria-label="Roll back ${escapeHtml(item.name)}">${app.icon("undo", 12)} Roll Back</button>
                <button class="text-btn text-btn--delete" type="button" data-action="delete-archive" data-id="${escapeHtml(entry.id)}" aria-label="Delete ${escapeHtml(item.name)} permanently">${app.icon("trash", 12)} Delete</button>
              </div>
            </td>
          </tr>`;
      }).join("");
    } else {
      const message = store.archives.length
        ? `No archived data match “${query.trim()}”.`
        : "No deleted data.";
      tbody.innerHTML = `<tr><td class="empty" colspan="5">${escapeHtml(message)}</td></tr>`;
    }

    const total = store.archives.length;
    count.textContent = q ? `${list.length} of ${total} records` : `${total} archived ${total === 1 ? "record" : "records"}`;
  }

  search.addEventListener("input", () => {
    query = search.value;
    render();
  });

  tbody.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const entry = store.archives.find((item) => item.id === button.dataset.id);
    if (!entry) return;

    if (button.dataset.action === "restore") {
      await restoreEntry(entry);
      return;
    }

    if (button.dataset.action === "delete-archive") {
      deleteEntry(entry);
    }
  });

  render();
})();
