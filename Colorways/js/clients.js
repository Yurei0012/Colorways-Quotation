/* Clients page — search, edit and delete. The client list comes from the server. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return; // app.js bailed out because nobody is signed in
  const { $, $$, icon, escapeHtml, toast, api, reportError, fieldError } = app;
  const auth = window.ColorwaysAuth;

  const tbody = $("#client-rows");
  const search = $("#search");
  const count = $("#count");
  const editDialog = $("#edit-dialog");
  const editForm = $("#edit-form");
  const deleteDialog = $("#delete-dialog");

  const fields = {
    name: $("#c-name"),
    company: $("#c-company"),
    address: $("#c-address"),
    mobile: $("#c-mobile"),
    designation: $("#c-designation"),
    paymentTerms: $("#c-terms"),
  };

  let query = "";
  let editing = null;        // id of the client in the edit dialog
  let pendingDelete = null;  // id of the client waiting for delete confirmation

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
    const purchased = itemsOf(client)
      .map((p) => `<span class="stack"><span>${escapeHtml(text(p.item))}</span>${text(p.qty) ? `<span>(${escapeHtml(text(p.qty))})</span>` : ""}</span>`)
      .join("") || "—";
    const orDash = (value) => escapeHtml(text(value)) || "—";

    return `
      <tr data-id="${escapeHtml(client.id)}">
        <td class="cell-name">${name}</td>
        <td>${orDash(client.company)}</td>
        <td>${orDash(client.clientId)}</td>
        <td class="cell-address">${orDash(client.address)}</td>
        <td class="cell-nowrap">${orDash(client.mobile)}</td>
        <td>${purchased}</td>
        <td>${orDash(client.designation)}</td>
        <td>${orDash(client.paymentTerms)}</td>
        <td>${escapeHtml(String(Number(client.quotations) || 0))}</td>
        <td>
          <div class="row-actions">
            <button class="text-btn text-btn--edit" type="button" data-action="edit" aria-label="Edit ${name}">${icon("pencil", 12)} Edit</button>
            <button class="text-btn text-btn--delete" type="button" data-action="delete" aria-label="Delete ${name}">${icon("trash", 12)} Delete</button>
          </div>
        </td>
      </tr>`;
  }

  function matches(client) {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const haystack = [
      client.name, client.company, client.clientId, client.address, client.mobile,
      itemsText(client), client.designation, client.paymentTerms,
    ].map(text).join(" ").toLowerCase();
    return haystack.includes(q);
  }

  function render() {
    const list = clients.filter(matches);
    if (list.length) {
      tbody.innerHTML = list.map(rowHtml).join("");
    } else {
      const message = !loaded ? "Loading clients…" : clients.length
        ? `No clients match “${query.trim()}”.`
        : "No clients yet. Add one from the Quotation page.";
      tbody.innerHTML = `<tr><td class="empty" colspan="10">${escapeHtml(message)}</td></tr>`;
    }

    const total = clients.length;
    const noun = total === 1 ? "Client" : "Clients";
    count.textContent = query.trim() ? `${list.length} of ${total} • ${noun}` : `${total} • ${noun}`;
  }

  /* ---------- Table actions ---------- */

  tbody.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const client = findClient(button.closest("tr").dataset.id);
    if (!client) return;
    if (!canModify()) return refuse();

    if (button.dataset.action === "edit") openEdit(client);
    if (button.dataset.action === "delete") openDelete(client);
  });

  /* ---------- Edit ---------- */

  function openEdit(client) {
    editing = client.id;
    $("#edit-lead").textContent = `Client ID ${text(client.clientId) || "—"}. Items purchased and the quotation count update on their own.`;
    Object.entries(fields).forEach(([key, input]) => {
      input.value = text(client[key]);
      fieldError(input, "");
    });
    editDialog.showModal();
    fields.name.focus();
    fields.name.select();
  }

  editForm.addEventListener("input", (event) => {
    if (event.target.matches("[aria-invalid]")) fieldError(event.target, "");
  });

  editForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!canModify()) { editDialog.close(); return refuse(); }
    const client = findClient(editing);
    if (!client) { editDialog.close(); return; }

    const next = Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, text(input.value)]));
    Object.values(fields).forEach((input) => fieldError(input, ""));

    if (!next.name) fieldError(fields.name, "Enter the client's name.");
    if (!next.company) fieldError(fields.company, "Enter the company name.");
    if (!next.address) fieldError(fields.address, "Enter an address.");
    if (next.mobile && (!/^[+\d][\d\s\-()]*$/.test(next.mobile) || next.mobile.replace(/\D/g, "").length < 7)) {
      fieldError(fields.mobile, "Use digits only, e.g. 0912-345-6789.");
    }
    const firstInvalid = $("[aria-invalid='true']", editForm);
    if (firstInvalid) { firstInvalid.focus(); return; }

    const changed = Object.keys(next).filter((key) => next[key] !== text(client[key]));
    if (!changed.length) {
      editDialog.close();
      toast("No changes to save.");
      return;
    }

    try {
      Object.assign(client, (await api.put(`/clients/${client.id}`, next)).client);
    } catch (error) {
      if (error.status === 409) fieldError(fields.company, error.message);
      else reportError(error);
      return;
    }
    editDialog.close();
    render();
    const again = tbody.querySelector(`tr[data-id="${CSS.escape(client.id)}"] [data-action="edit"]`);
    if (again) again.focus();
    toast(`${next.name} was updated.`);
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
    render();
  });

  render();
  api.get("/clients")
    .then((data) => { clients = data.clients; loaded = true; render(); })
    .catch((error) => { loaded = true; render(); reportError(error); });
})();
