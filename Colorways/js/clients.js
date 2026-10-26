/* Clients page — search, edit and delete. The client list lives in the shared store (app.js). */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return; // app.js bailed out because nobody is signed in
  const { $, $$, icon, escapeHtml, toast, store, fieldError } = app;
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
  let clientsLoading = true;
  let clientsLoadError = "";

  const text = (value) => String(value ?? "").trim();
  const findClient = (id) => store.clients.find((c) => c.id === id);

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

  // The client record holds the starting figures (the sample clients' history). Database-backed
  // quotations add to the count and purchased-item totals shown here.
  let saved = [];

  const quotationsOf = (client) => saved.filter((q) => String(q.clientId ?? "") === String(client.id));
  const quotationCount = (client) => Number(client.quotations) || 0;

  function itemsOf(client) {
    const base = Array.isArray(client.purchased) ? client.purchased : [];
    const totals = new Map();
    quotationsOf(client).forEach((quotation) => {
      (Array.isArray(quotation.items) ? quotation.items : []).forEach((line) => {
        const item = text(line.name || line.description);
        if (!item) return;
        const unit = text(line.uom);
        const key = `${item.toLowerCase()}|${unit.toLowerCase()}`;
        const row = totals.get(key) || { item, unit, qty: 0 };
        row.qty += Number(line.qty ?? line.quantity) || 0;
        totals.set(key, row);
      });
    });
    const added = [...totals.values()].map((row) => ({ item: row.item, qty: `${row.qty}${row.unit ? ` ${row.unit}` : ""}` }));
    return [...base, ...added];
  }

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
        <td>${escapeHtml(String(quotationCount(client)))}</td>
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
    if (clientsLoading) {
      tbody.innerHTML = `<tr><td class="empty" colspan="10">Loading clients…</td></tr>`;
      count.textContent = "Loading clients…";
      return;
    }
    if (clientsLoadError) {
      tbody.innerHTML = `<tr><td class="empty" colspan="10">${escapeHtml(clientsLoadError)}</td></tr>`;
      count.textContent = "Clients unavailable";
      return;
    }

    const list = store.clients.filter(matches);
    if (list.length) {
      tbody.innerHTML = list.map(rowHtml).join("");
    } else {
      const message = store.clients.length
        ? `No clients match “${query.trim()}”.`
        : "No clients yet.";
      tbody.innerHTML = `<tr><td class="empty" colspan="10">${escapeHtml(message)}</td></tr>`;
    }

    const total = store.clients.length;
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
    if (!next.mobile) {
      fieldError(fields.mobile, "Enter a mobile number.");
    } else if (!/^[+\d][\d\s\-()]*$/.test(next.mobile) || next.mobile.replace(/\D/g, "").length < 7) {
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
      const saved = await window.ColorwaysClientApi.update({ ...client, ...next });
      Object.assign(client, saved);
    } catch (error) {
      console.error("Could not update the client in the database.", error);
      toast(error.message || "Client changes could not be saved.", 4500);
      return;
    }
    store.addLog({
      activity: "Edited Client",
      module: "Clients",
      detail: `Updated the details for ${next.name}.`,
    });
    editDialog.close();
    render();
    const again = tbody.querySelector(`tr[data-id="${CSS.escape(client.id)}"] [data-action="edit"]`);
    if (again) again.focus();
    toast(`${next.name} was updated.`);
  });

  /* ---------- Delete ---------- */

  function openDelete(client) {
    pendingDelete = client.id;
    $("#delete-text").textContent = `${text(client.name)} (${text(client.company)}) will be removed from your clients. This can't be undone.`;
    deleteDialog.showModal();
  }

  $("#confirm-delete").addEventListener("click", async () => {
    const client = findClient(pendingDelete);
    if (!client) return;
    if (!canModify()) return refuse();

    try {
      await window.ColorwaysClientApi.remove(client.id);
    } catch (error) {
      console.error("Could not archive the client in the database.", error);
      toast(error.message || "Client could not be deleted.", 4500);
      return;
    }
    deleteDialog.close();
    pendingDelete = null;
    store.clients.splice(store.clients.indexOf(client), 1);
    store.archive("Client", client);
    store.addLog({
      activity: "Deleted Client",
      module: "Clients",
      detail: `Deleted the client ${text(client.name)} (${text(client.company)}).`,
    });
    render();
    window.ColorwaysClientApi.list().then((records) => {
      store.clients.splice(0, store.clients.length, ...records);
      render();
    }).catch((error) => {
      console.error("Could not load clients from the database.", error);
      toast(error.message || "Clients could not be loaded from the database.", 5000);
    });
    toast(`${text(client.name)} was deleted.`);
  });

  /* ---------- Search ---------- */

  search.addEventListener("input", () => {
    query = search.value;
    render();
  });

  render();
  window.ColorwaysClientApi.list().then((records) => {
    store.clients.splice(0, store.clients.length, ...records);
    clientsLoading = false;
    render();
  }).catch((error) => {
    console.error("Could not load clients from the database.", error);
    clientsLoading = false;
    clientsLoadError = "Clients could not be loaded from the database.";
    toast(error.message || clientsLoadError, 5000);
    render();
  });
  const currentUser = auth.session();
  if (currentUser && (currentUser.role === "admin" || currentUser.access?.quotation || currentUser.access?.saved)) {
    window.ColorwaysQuotationApi.list().then((records) => {
      saved = records.filter((quotation) => quotation && typeof quotation === "object");
      render();
    }).catch((error) => {
      console.error("Could not load quotations for client history.", error);
      toast(error.message || "Quotation history could not be loaded.", 4500);
    });
  }
})();
