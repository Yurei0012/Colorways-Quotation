/* Archive page (administrator only) — everything that was deleted waits here for a restore or a hard delete. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return;
  const { $, icon, escapeHtml, toast, api, reportError } = app;

  const tbody = $("#archive-rows");
  const search = $("#search");
  const typeFilter = $("#type-filter");
  const count = $("#count");
  const deleteDialog = $("#delete-dialog");

  let entries = [];
  let loaded = false;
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
    return `
      <tr data-id="${escapeHtml(entry.id)}">
        <td><span class="badge">${escapeHtml(entry.typeLabel)}</span></td>
        <td class="cell-name">${title}</td>
        <td>${escapeHtml(entry.subtitle) || "—"}</td>
        <td>${escapeHtml(entry.deletedBy) || "—"}</td>
        <td><span class="stamp"><span>${date}</span><span>${time}</span></span></td>
        <td class="col-center"><button class="text-btn text-btn--save" type="button" data-action="restore" aria-label="Restore ${title}">${icon("undo", 12)} Restore</button></td>
        <td class="col-center"><button class="text-btn text-btn--delete" type="button" data-action="delete" aria-label="Permanently delete ${title}">${icon("trash", 12)} Delete</button></td>
      </tr>`;
  }

  function render() {
    const list = entries.filter(matches);
    tbody.innerHTML = list.length
      ? list.map(rowHtml).join("")
      : `<tr><td class="empty" colspan="7">${escapeHtml(!loaded ? "Loading archive…" : entries.length ? "Nothing in the archive matches." : "The archive is empty.")}</td></tr>`;
    count.textContent = `${entries.length} ${entries.length === 1 ? "Entry" : "Entries"}`;
    $("#empty-archive").disabled = !entries.length;
  }

  tbody.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const entry = entries.find((e) => e.id === button.closest("tr").dataset.id);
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
        entries = typeFilter.value === "all" ? [] : entries.filter((e) => e.type !== typeFilter.value);
        toast("Archive emptied.");
      } else if (pending) {
        await api.del(`/archive/${pending.id}`);
        entries = entries.filter((e) => e !== pending);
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
    .finally(() => { loaded = true; render(); });
})();
