/* Clients page — search, edit and delete. The client list comes from the server. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return; // app.js bailed out because nobody is signed in
  const { $, $$, icon, escapeHtml, toast, api, reportError, fieldError, isPersonName, PERSON_NAME_ERROR, confirm: askConfirm } = app;
  const auth = window.ColorwaysAuth;

  const tbody = $("#client-rows");
  const search = $("#search");
  const count = $("#count");
  const pagination = $("#client-pagination");
  const editForm = $("#edit-form");
  const deleteDialog = $("#delete-dialog");
  const viewDialog = $("#client-view-dialog");
  const cancelEdit = $("#cancel-edit");
  const notificationTarget = app.takeNotificationTarget("client");

  const fields = {
    company: $("#c-company"),
    tinNumber: $("#c-tin"),
    industry: $("#c-industry"),
    address: $("#c-address"),
    mobile: $("#c-mobile"),
    landline: $("#c-landline"),
    name: $("#c-name"),
    designation: $("#c-designation"),
    paymentTerms: $("#c-terms"),
  };
  const fieldFilters = {
    company: /[^a-zA-Z0-9@.]/g,
    tinNumber: /[^0-9-]/g,
    industry: /[<>]/g,
    mobile: /[^0-9-]/g,
    landline: /[^0-9-]/g,
    name: /[^a-zA-Z0-9@.]/g,
    designation: /[<>]/g,
    paymentTerms: /[<>]/g,
  };

  function cleanFieldValue(key, value) {
    const filter = fieldFilters[key];
    return filter ? String(value ?? "").replace(filter, "") : String(value ?? "");
  }

  function filterInput(input, pattern) {
    const original = input.value;
    const cursor = input.selectionStart;
    const cleaned = original.replace(pattern, "");
    if (cleaned === original) return;
    input.value = cleaned;
    if (typeof cursor === "number") {
      const position = original.slice(0, cursor).replace(pattern, "").length;
      input.setSelectionRange(position, position);
    }
  }

  let query = "";
  let editing = null;        // id of the client being edited (null = adding a new one)
  let pendingDelete = null;  // id of the client waiting for delete confirmation
  const selectedIds = new Set();
  const PAGE_SIZE = 7;
  let currentPage = 1;
  let clientSubmitKey = "";

  const text = (value) => String(value ?? "").trim();
  let clients = [];
  let loaded = false;
  const findClient = (id) => clients.find((c) => c.id === id);

  // Everyone who can open this page (an admin, or an employee an admin gave Clients access) may
  // edit and delete. It is checked again at the moment of the action, so taking the Clients
  // tick away from an employee stops them without waiting for a reload.
  function canModify() {
    const me = auth.session();
    return Boolean(me && (me.role === "admin" || (me.access && me.access.clients)));
  }

  function refuse() {
    toast("You don't have access to change clients.", 3500);
  }

  /* ---------- Rendering ---------- */

  const itemsOf = (client) => (Array.isArray(client.purchased) ? client.purchased : []);

  function itemsText(client) {
    return itemsOf(client).map((p) => `${text(p.item)} ${text(p.qty)}`).join(" ");
  }

  function rowHtml(client) {
    const name = escapeHtml(text(client.name));
    const orDash = (value) => escapeHtml(text(value)) || "—";

    return `
      <tr data-id="${escapeHtml(client.id)}">
        <td class="col-center select-col"><input type="checkbox" data-select-id="${escapeHtml(client.id)}" aria-label="Select ${name}"${selectedIds.has(String(client.id)) ? " checked" : ""}></td>
        <td class="cell-nowrap"><strong>${orDash(client.companyCode)}</strong></td>
        <td class="cell-name">${orDash(client.company)}</td>
        <td class="cell-nowrap">${orDash(client.tinNumber)}</td>
        <td class="cell-address">${orDash(client.address)}</td>
        <td class="cell-nowrap">${orDash(client.mobile)}</td>
        <td class="cell-nowrap">${orDash(client.landline)}</td>
        <td>${name}</td>
        <td>${orDash(client.designation)}</td>
        <td>${orDash(client.industry)}</td>
        <td>${orDash(client.paymentTerms)}</td>
        <td>${escapeHtml(String(Number(client.quotations) || 0))}</td>
        <td>
          <div class="row-actions">
            <button class="icon-action" type="button" data-action="view" aria-label="View all details for ${name}" title="View all">${icon("eye", 16)}</button>
            <button class="icon-action" type="button" data-action="edit" aria-label="Edit client ${name}">${icon("pencil", 16)}</button>
            <button class="icon-action icon-action--danger" type="button" data-action="delete" aria-label="Delete client ${name}">${icon("trash", 16)}</button>
          </div>
        </td>
      </tr>`;
  }

  function matches(client) {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const haystack = [
      client.name, client.company, client.companyCode, client.tinNumber, client.address, client.mobile, client.landline,
      itemsText(client), client.designation, client.industry, client.paymentTerms,
    ].map(text).join(" ").toLowerCase();
    return haystack.includes(q);
  }

  function render() {
    const list = clients.filter(matches);
    const pageCount = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    currentPage = Math.min(currentPage, pageCount);
    const { start, end } = pageRange(currentPage, list.length, pageCount);
    const pageRows = list.slice(start, end);

    if (pageRows.length) {
      tbody.innerHTML = pageRows.map(rowHtml).join("");
    } else {
      const message = !loaded ? "Loading clients…" : clients.length
        ? `No clients match “${query.trim()}”.`
        : "No clients yet. Add one using the form.";
      tbody.innerHTML = `<tr><td class="empty" colspan="13">${escapeHtml(message)}</td></tr>`;
    }

    renderPagination(list.length, pageCount);
    const total = clients.length;
    const noun = total === 1 ? "Client" : "Clients";
    count.textContent = query.trim() ? `${list.length} of ${total} • ${noun}` : `${total} • ${noun}`;
    syncSelection();
  }

  function pageRange(page, total, pageCount) {
    const baseSize = Math.floor(total / pageCount);
    const extraRows = total % pageCount;
    const start = (page - 1) * baseSize + Math.min(page - 1, extraRows);
    return { start, end: start + baseSize + (page <= extraRows ? 1 : 0) };
  }

  function pageForClient(id, list) {
    const index = list.findIndex((client) => String(client.id) === id);
    if (index < 0) return 0;
    const pageCount = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    for (let page = 1; page <= pageCount; page += 1) {
      const { start, end } = pageRange(page, list.length, pageCount);
      if (index >= start && index < end) return page;
    }
    return 0;
  }

  function renderPagination(total, pageCount) {
    const { start, end } = pageRange(currentPage, total, pageCount);
    const first = total ? start + 1 : 0;
    const last = total ? end : 0;
    const pageNumbers = pageCount <= 3
      ? Array.from({ length: pageCount }, (_, index) => index + 1)
      : currentPage <= 2
        ? [1, 2, 3]
        : currentPage >= pageCount - 1
          ? [pageCount - 2, pageCount - 1, pageCount]
          : [currentPage - 1, currentPage, currentPage + 1];
    const pageButtons = pageNumbers.map((page) =>
      `<button class="saved-page-button${page === currentPage ? " is-current" : ""}" type="button" data-page="${page}" aria-label="Go to page ${page}"${page === currentPage ? ' aria-current="page"' : ""}>${page}</button>`);

    pagination.innerHTML = `
      <span class="saved-pagination__summary" aria-live="polite">Showing ${first}–${last} of ${total}</span>
      <div class="saved-pagination__pages">
        <button class="saved-page-button" type="button" data-page="${Math.max(1, currentPage - 1)}" aria-label="Previous page"${currentPage === 1 ? " disabled" : ""}>${icon("back", 14)}</button>
        ${pageButtons.join("")}
        <button class="saved-page-button" type="button" data-page="${Math.min(pageCount, currentPage + 1)}" aria-label="Next page"${currentPage === pageCount ? " disabled" : ""}>${icon("arrowRight", 14)}</button>
      </div>`;
  }

  function openView(client) {
    const purchased = itemsOf(client)
      .map((item) => `${text(item.item)}${text(item.qty) ? ` (${text(item.qty)})` : ""}`)
      .filter(Boolean)
      .join(", ") || "—";
    const details = [
      ["Contact Person", client.name],
      ["TIN Number", client.tinNumber],
      ["Company Industry", client.industry],
      ["Address", client.address],
      ["Mobile No.", client.mobile],
      ["Landline No.", client.landline],
      ["Designation", client.designation],
      ["Payment Terms", client.paymentTerms],
      ["Items Purchased", purchased],
      ["Quotation Count", String(Number(client.quotations) || 0)],
      ["Date Added", client.createdAt],
    ];

    $("#client-view-title").textContent = text(client.company) || "Client details";
    $("#client-view-code").textContent = text(client.companyCode) || "—";
    $("#client-view-details").innerHTML = details
      .map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(text(value)) || "—"}</dd>`)
      .join("");
    viewDialog.showModal();
  }

  function syncSelection() {
    const filteredIds = clients.filter(matches).map((client) => String(client.id));
    const selected = filteredIds.filter((id) => selectedIds.has(id)).length;
    const selectAll = $("#client-select-all");
    selectAll.checked = filteredIds.length > 0 && selected === filteredIds.length;
    selectAll.indeterminate = selected > 0 && selected < filteredIds.length;
    $("#client-selected-count").textContent = `${selectedIds.size} selected`;
    $("#client-bulk-bar").hidden = selectedIds.size === 0;
  }

  /* ---------- Table actions ---------- */

  tbody.addEventListener("click", (event) => {
    const checkbox = event.target.closest("[data-select-id]");
    if (checkbox) {
      event.stopPropagation();
      if (checkbox.checked) selectedIds.add(String(checkbox.dataset.selectId));
      else selectedIds.delete(String(checkbox.dataset.selectId));
      syncSelection();
      return;
    }
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const client = findClient(button.closest("tr").dataset.id);
    if (!client) return;
    if (!canModify()) return refuse();

    if (button.dataset.action === "view") openView(client);
    if (button.dataset.action === "edit") openEdit(client);
    if (button.dataset.action === "delete") openDelete(client);
  });

  $("#client-select-all").addEventListener("change", (event) => {
    clients.filter(matches).forEach((client) => {
      if (event.target.checked) selectedIds.add(String(client.id));
      else selectedIds.delete(String(client.id));
    });
    render();
  });

  $("#client-deselect-all").addEventListener("click", () => {
    selectedIds.clear();
    render();
  });

  pagination.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-page]");
    if (!button || button.disabled) return;
    currentPage = Number(button.dataset.page);
    render();
    const currentButton = pagination.querySelector('[aria-current="page"]');
    if (currentButton) currentButton.focus();
  });

  $("#client-bulk-delete").addEventListener("click", async () => {
    const ids = [...selectedIds];
    if (!ids.length || !canModify()) return refuse();
    const confirmed = await askConfirm({
      title: "Archive selected clients?",
      message: `Archive ${ids.length} selected ${ids.length === 1 ? "client" : "clients"}?`,
      confirmText: "Archive",
      danger: true,
    });

    if (!confirmed) return;
    try {
      await api.post("/bulk", { operation: "client_delete", ids });
    } catch (error) {
      reportError(error);
      return;
    }
    selectedIds.clear();
    clients = clients.filter((client) => !ids.includes(String(client.id)));
    render();
    toast(`${ids.length} ${ids.length === 1 ? "client" : "clients"} moved to the Archive.`);
  });

  /* ---------- Edit ---------- */

  function openEdit(client, focus = true) {
    editing = client ? client.id : null;
    if (!client) clientSubmitKey = "";
    $("#edit-title").textContent = client ? "Edit client" : "Add client";
    $("#edit-lead").textContent = client
      ? "Items purchased and the quotation count update on their own."
      : "The Company ID is assigned automatically. People at the same company share one Company ID.";
    $("#edit-save").innerHTML = `${client ? icon("check", 14) : icon("plus", 14)} ${client ? "Save changes" : "Add client"}`;
    cancelEdit.hidden = !client;
    $("#c-code").value = client ? text(client.companyCode) : "";
    $("#c-count").value = String(client ? Number(client.quotations) || 0 : 0);
    Object.entries(fields).forEach(([key, input]) => {
      input.value = client ? cleanFieldValue(key, text(client[key])) : "";
      fieldError(input, "");
    });
    if (focus) {
      (client ? fields.name : fields.company).focus();
      $("#edit-title").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  cancelEdit.addEventListener("click", () => openEdit(null, false));
  openEdit(null, false);

  editForm.addEventListener("input", (event) => {
    const key = Object.keys(fields).find((field) => fields[field] === event.target);
    if (key && fieldFilters[key]) filterInput(event.target, fieldFilters[key]);
    if (event.target.matches("[aria-invalid]")) fieldError(event.target, "");
  });

  editForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!canModify()) return refuse();
    const client = editing ? findClient(editing) : null;
    if (editing && !client) { openEdit(null, false); return; }

    const next = Object.fromEntries(Object.entries(fields)
      .map(([key, input]) => [key, text(cleanFieldValue(key, input.value))]));
    Object.values(fields).forEach((input) => fieldError(input, ""));

    if (!next.company) fieldError(fields.company, "Enter the company name.");
    if (!next.name) fieldError(fields.name, "Enter the contact person.");
    else if (!isPersonName(next.name)) fieldError(fields.name, PERSON_NAME_ERROR);
    if (!next.address) fieldError(fields.address, "Enter an address.");
    const phone = (value, input, label) => {
      if (value && (!/^[0-9-]+$/.test(value) || value.replace(/\D/g, "").length < 7)) fieldError(input, `Use digits and dashes only for the ${label}.`);
    };
    phone(next.mobile, fields.mobile, "mobile number");
    phone(next.landline, fields.landline, "landline number");
    if (next.tinNumber && !/^[0-9][0-9-]{5,38}$/.test(next.tinNumber)) fieldError(fields.tinNumber, "Use digits and dashes, e.g. 123-456-789-000.");
    const firstInvalid = $("[aria-invalid='true']", editForm);
    if (firstInvalid) { firstInvalid.focus(); return; }

    if (client && Object.keys(next).every((key) => next[key] === text(client[key]))) {
      openEdit(null, false);
      toast("No changes to save.");
      return;
    }

    const save = $("#edit-save");
    save.disabled = true;
    try {
      if (client) {
        Object.assign(client, (await api.put(`/clients/${client.id}`, next)).client);
      } else {
        if (!clientSubmitKey) clientSubmitKey = api.idempotencyKey();
        clients.push((await api.post("/clients", next, { idempotencyKey: clientSubmitKey })).client);
      }
    } catch (error) {
      if (error.status === 409) fieldError(fields.company, error.message);
      else reportError(error);
      return;
    } finally {
      save.disabled = false;
    }
    openEdit(null, false);
    clientSubmitKey = "";
    render();
    toast(client ? `${next.name} was updated.` : `${next.name} was added.`);
  });

  /* ---------- Delete ---------- */

  function openDelete(client) {
    pendingDelete = client.id;
    $("#delete-text").textContent = `${text(client.name)} (${text(client.company)}) will be moved to the Archive. An administrator can restore it or delete it permanently.`;
    deleteDialog.showModal();
  }

  $("#confirm-delete").addEventListener("click", async () => {
    deleteDialog.close();
    const client = findClient(pendingDelete);
    pendingDelete = null;
    if (!client) return;
    if (!canModify()) return refuse();

    try {
      await api.del(`/clients/${client.id}`);
    } catch (error) {
      return reportError(error);
    }
    clients.splice(clients.indexOf(client), 1);
    render();
    toast(`${text(client.name)} was moved to the Archive.`);
  });

  /* ---------- Search ---------- */

  search.addEventListener("input", () => {
    query = search.value;
    currentPage = 1;
    render();
  });

  render();
  api.get("/clients")
    .then((data) => {
      clients = data.clients;
      loaded = true;
      const notificationPage = notificationTarget && pageForClient(notificationTarget.id, clients.filter(matches));
      if (notificationPage) currentPage = notificationPage;
      render();
      if (notificationTarget) {
        const row = [...tbody.querySelectorAll("tr[data-id]")].find((item) => item.dataset.id === notificationTarget.id);
        app.highlightNotification(row);
      }
    })
    .catch((error) => { loaded = true; render(); reportError(error); });
})();