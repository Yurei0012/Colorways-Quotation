/* Employees page — search, access editing (Save / Undo), password reveal, add, delete. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return; // app.js bailed out because nobody is signed in
  const { $, $$, icon, escapeHtml, toast, store, ACCESS, accessMenu } = app;

  const tbody = $("#employee-rows");
  const search = $("#search");
  const count = $("#count");
  const deleteDialog = $("#delete-dialog");

  const drafts = new Map();   // employee id -> unsaved access changes
  let query = "";
  let pendingDelete = null;

  const findEmployee = (id) => store.employees.find((e) => e.id === id);
  const sameAccess = (a, b) => ACCESS.every(({ key }) => Boolean(a[key]) === Boolean(b[key]));

  /* ---------- Rendering ---------- */

  function rowHtml(emp) {
    const name = escapeHtml(emp.name);
    const dirty = drafts.has(emp.id);
    const access = drafts.get(emp.id) || emp.access;

    return `
      <tr data-id="${escapeHtml(emp.id)}">
        <td class="cell-name">${name}</td>
        <td>${escapeHtml(emp.email)}</td>
        <td><span class="pw__text">Set in database</span></td>
        <td>${accessMenu.html(access, { id: `access-${emp.id}`, owner: emp.name })}</td>
        <td>
          <div class="row-actions">
            <button class="text-btn text-btn--save" type="button" data-action="save"${dirty ? "" : " disabled"}>${icon("check", 12)} Save</button>
            <button class="text-btn text-btn--undo" type="button" data-action="undo"${dirty ? "" : " disabled"}>${icon("undo", 12)} Undo</button>
          </div>
        </td>
        <td class="col-center"><button class="text-btn text-btn--delete" type="button" data-action="delete" aria-label="Delete ${name}">${icon("trash", 12)} Delete</button></td>
      </tr>`;
  }

  function matches(emp) {
    const q = query.trim().toLowerCase();
    return !q || emp.name.toLowerCase().includes(q) || emp.email.toLowerCase().includes(q);
  }

  function updateCount(shown) {
    const total = store.employees.length;
    const noun = total === 1 ? "Employee" : "Employees";
    count.textContent = query.trim() ? `${shown} of ${total} ${noun}` : `${total} ${noun}`;
  }

  function render() {
    const list = store.employees.filter(matches);
    if (list.length) {
      tbody.innerHTML = list.map(rowHtml).join("");
    } else {
      const text = store.employees.length
        ? `No employees match “${query.trim()}”.`
        : "No employees yet. Use Add Employee to create one.";
      tbody.innerHTML = `<tr><td class="empty" colspan="6">${escapeHtml(text)}</td></tr>`;
    }
    updateCount(list.length);
  }

  // Re-render one row in place (keeps scroll position and, optionally, focus).
  function renderRow(id, focusSelector) {
    const emp = findEmployee(id);
    const current = tbody.querySelector(`tr[data-id="${CSS.escape(id)}"]`);
    if (!emp || !current) return;
    const tpl = document.createElement("template");
    tpl.innerHTML = rowHtml(emp).trim();
    const fresh = tpl.content.firstElementChild;
    current.replaceWith(fresh);
    if (focusSelector) {
      const target = fresh.querySelector(focusSelector);
      if (target) target.focus();
    }
  }

  /* ---------- Table events ---------- */

  tbody.addEventListener("change", (event) => {
    const box = event.target.closest("input[data-access]");
    if (!box) return;
    const tr = box.closest("tr");
    const emp = findEmployee(tr.dataset.id);
    if (!emp) return;

    const draft = { ...(drafts.get(emp.id) || emp.access), [box.dataset.access]: box.checked };
    if (sameAccess(draft, emp.access)) drafts.delete(emp.id);
    else drafts.set(emp.id, draft);

    const dirty = drafts.has(emp.id);
    $$('[data-action="save"], [data-action="undo"]', tr).forEach((button) => { button.disabled = !dirty; });
  });

  tbody.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button || button.disabled) return;
    const emp = findEmployee(button.closest("tr").dataset.id);
    if (!emp) return;

    switch (button.dataset.action) {
      case "save": {
        const draft = drafts.get(emp.id);
        if (!draft) return;
        button.disabled = true;
        try {
          const response = await fetch(`/api/employees/${encodeURIComponent(emp.id)}/access`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ access: draft }),
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.error || "Couldn't update access.");
          emp.access = result.access;
          drafts.delete(emp.id);
          store.addLog({ activity: "Updated Access", module: "Administration", detail: `Updated workspace edit access for ${emp.name}.` });
          renderRow(emp.id);
          toast(ACCESS.some(({ key }) => emp.access[key])
            ? `Access updated for ${emp.name}.`
            : `Access updated for ${emp.name}. This account is now restricted and can't sign in.`);
        } catch (error) {
          button.disabled = false;
          toast(error.message || "Couldn't update access.", 4500);
        }
        break;
      }

      case "undo":
        drafts.delete(emp.id);
        renderRow(emp.id);
        break;

      case "delete":
        pendingDelete = emp.id;
        $("#delete-text").textContent = `${emp.name} (${emp.email}) will lose access to the workspace. This can't be undone.`;
        deleteDialog.showModal();
        break;
    }
  });

  $("#confirm-delete").addEventListener("click", async () => {
    deleteDialog.close();
    const emp = findEmployee(pendingDelete);
    pendingDelete = null;
    if (!emp) return;

    try {
      const response = await fetch(`/api/employees/${encodeURIComponent(emp.id)}`, { method: "DELETE" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Couldn't delete this account.");
      store.employees.splice(store.employees.indexOf(emp), 1);
      drafts.delete(emp.id);
      store.archive("Employee", emp);
      store.addLog({ activity: "Deleted Employee", module: "Administration", detail: `Deleted the account for ${emp.name} (${emp.email}).` });
      render();
      toast(`${emp.name} was deleted.`);
    } catch (error) {
      toast(error.message || "Couldn't delete this account.", 4500);
    }
  });

  /* ---------- Search ---------- */

  search.addEventListener("input", () => {
    query = search.value;
    render();
  });

  // Adding employees happens on register.html (the Add Employee button links there).

  accessMenu.bind(tbody);
  render();
  fetch("/api/employees")
    .then(async (response) => {
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Couldn't load employee accounts.");
      store.employees.splice(0, store.employees.length, ...result.employees);
      render();
    })
    .catch((error) => toast(error.message || "Couldn't load employee accounts.", 4500));
})();
