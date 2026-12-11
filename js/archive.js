/* Archive page (administrator only) — everything that was deleted waits here for a restore or a hard delete. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return;
  const { $, icon, escapeHtml, toast, api, reportError, confirm: askConfirm } = app;

  const tbody = $("#archive-rows");
  const search = $("#search");
  const typeFilter = $("#type-filter");
  const count = $("#count");
  const deleteDialog = $("#delete-dialog");
  let notificationTarget = app.takeNotificationTarget("archive");

  let entries = [];
  let loaded = false;
  const selectedIds = new Set();
  let pending = null;       // entry waiting for the permanent-delete confirmation
  let confirmEmpty = false; // the dialog is asking about "Empty archive"

  const pad = (n) => String(n).padStart(2, "0");
  function stamp(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return { date: "—", time: "" };
    return { date: `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` };
  }

  function matches(entry) {
    if (typeFilter.value !== "all" && entry.type !== typeFilter.value) return false;
    const q = search.value.trim().toLowerCase();
    return !q || [entry.title, entry.subtitle, entry.typeLabel, entry.deletedBy].some((x) => String(x).toLowerCase().includes(q));
  }

  function rowHtml(entry) {
    const { date, time } = stamp(entry.deletedAt);
    const title = escapeHtml(entry.title);
    const selected = selectedIds.has(String(entry.id));
    return `
      <tr data-id="${escapeHtml(entry.id)}" tabindex="0" aria-selected="${selected}"${selected ? ' class="is-selected"' : ""}>
        <td><span class="badge">${escapeHtml(entry.typeLabel)}</span></td>
        <td class="cell-name">${title}</td>
        <td>${escapeHtml(entry.subtitle) || "—"}</td>
        <td>${escapeHtml(entry.deletedBy) || "—"}</td>
        <td><span class="stamp"><span>${date}</span><span>${time}</span></span></td>
        <td class="col-center"><button class="icon-action" type="button" data-action="restore" aria-label="Restore record ${title}">${icon("undo", 16)}</button></td>
        <td class="col-center"><button class="icon-action icon-action--danger" type="button" data-action="delete" aria-label="Permanently delete record ${title}">${icon("trash", 16)}</button></td>
      </tr>`;
  }

  function render() {
    const list = entries.filter(matches);
    tbody.innerHTML = list.length
      ? list.map(rowHtml).join("")
      : `<tr><td class="empty" colspan="7">${escapeHtml(!loaded ? "Loading archive…" : entries.length ? "Nothing in the archive matches." : "The archive is empty.")}</td></tr>`;
    count.textContent = `${entries.length} ${entries.length === 1 ? "Entry" : "Entries"}`;
    $("#empty-archive").disabled = !entries.length;
    syncSelection();
  }

  function syncSelection() {
    const hasSelection = selectedIds.size > 0;
    $("#archive-selected-count").textContent = `${selectedIds.size} selected`;
    $("#archive-deselect-all").disabled = !hasSelection;
    $("#archive-bulk-restore").disabled = !hasSelection;
    $("#archive-bulk-delete").disabled = !hasSelection;
  }

  // Toggle one row in the multi-selection, then re-render so is-selected / aria-selected follow.
  function toggleRow(id) {
    if (selectedIds.has(id)) selectedIds.delete(id);
    else selectedIds.add(id);
    render();
    // render() rebuilds the rows, so put keyboard focus back on the one that was toggled.
    const row = [...tbody.querySelectorAll("tr[data-id]")].find((r) => r.dataset.id === id);
    if (row) row.focus({ preventScroll: true });
  }

  tbody.addEventListener("click", async (event) => {
    // Row action buttons are handled first and never toggle the selection.
    const button = event.target.closest("[data-action]");
    if (!button) {
      const row = event.target.closest("tr[data-id]");
      if (row) toggleRow(row.dataset.id);
      return;
    }
    const entry = entries.find((e) => String(e.id) === button.closest("tr").dataset.id);
    if (!entry) return;

    if (button.dataset.action === "restore") {
      button.disabled = true;
      try {
        await api.post(`/archive/${entry.id}/restore`, {});
      } catch (error) {
        button.disabled = false;
        reportError(error);
        return;
      }
      entries = entries.filter((e) => e !== entry);
      selectedIds.delete(String(entry.id));
      render();
      toast(`${entry.title} was restored.`);
    } else {
      pending = entry;
      confirmEmpty = false;
      $("#delete-title").textContent = "Delete permanently?";
      $("#delete-text").textContent = `${entry.typeLabel} “${entry.title}” will be deleted for good. This can't be undone.`;
      deleteDialog.showModal();
    }
  });

  tbody.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " " && event.key !== "Spacebar") return;
    const row = event.target.closest("tr[data-id]");
    if (!row || event.target !== row) return; // let Enter/Space on Restore/Delete buttons behave normally
    event.preventDefault();                   // stop Space from scrolling the page
    toggleRow(row.dataset.id);
  });

  async function bulkArchive(operation, title, message, confirmText) {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const confirmed = await askConfirm({ title, message: `${message} ${ids.length} selected ${ids.length === 1 ? "entry" : "entries"}?`, confirmText, danger: operation === "archive_delete" });
    if (!confirmed) return;
    try {
      await api.post("/bulk", { operation, ids });
    } catch (error) {
      reportError(error);
      return;
    }
    selectedIds.clear();
    entries = entries.filter((entry) => !ids.includes(String(entry.id)));
    render();
    toast(`${ids.length} archive ${ids.length === 1 ? "entry" : "entries"} ${operation === "archive_restore" ? "restored" : "permanently deleted"}.`);
  }

  $("#archive-bulk-restore").addEventListener("click", () =>
    bulkArchive("archive_restore", "Restore selected entries?", "Restore", "Restore"));
  $("#archive-bulk-delete").addEventListener("click", () =>
    bulkArchive("archive_delete", "Delete selected entries permanently?", "Permanently delete", "Delete"));
  $("#archive-deselect-all").addEventListener("click", () => {
    selectedIds.clear();
    render();
  });

  $("#empty-archive").addEventListener("click", () => {
    pending = null;
    confirmEmpty = true;
    const scope = typeFilter.value === "all" ? "everything in the archive" : `every ${typeFilter.options[typeFilter.selectedIndex].text.toLowerCase()} entry`;
    $("#delete-title").textContent = "Empty the archive?";
    $("#delete-text").textContent = `This permanently deletes ${scope}. This can't be undone.`;
    deleteDialog.showModal();
  });

  $("#confirm-delete").addEventListener("click", async () => {
    deleteDialog.close();
    try {
      if (confirmEmpty) {
        const type = typeFilter.value === "all" ? "" : `?type=${encodeURIComponent(typeFilter.value)}`;
        await api.del(`/archive${type}`);
        const removed = typeFilter.value === "all" ? entries : entries.filter((e) => e.type === typeFilter.value);
        removed.forEach((e) => selectedIds.delete(String(e.id)));
        entries = entries.filter((e) => !removed.includes(e));
        toast("Archive emptied.");
      } else if (pending) {
        await api.del(`/archive/${pending.id}`);
        entries = entries.filter((e) => e !== pending);
        selectedIds.delete(String(pending.id));
        toast(`${pending.title} was permanently deleted.`);
      }
    } catch (error) {
      reportError(error);
    }
    pending = null;
    confirmEmpty = false;
    render();
  });

  search.addEventListener("input", render);
  typeFilter.addEventListener("change", render);

  render();
  api.get("/archive")
    .then((data) => { entries = data.entries; })
    .catch((error) => reportError(error))
    .finally(() => {
      loaded = true;
      render();
      const target = notificationTarget;
      notificationTarget = null;
      if (target) {
        const row = [...tbody.querySelectorAll("tr[data-id]")].find((item) => item.dataset.id === target.id);
        app.highlightNotification(row || count);
      }
    });
})();