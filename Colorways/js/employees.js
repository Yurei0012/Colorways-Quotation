/* Employees page — search, access editing (Save / Undo), password reveal, add, delete. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return; // app.js bailed out because nobody is signed in
  const { $, $$, icon, escapeHtml, toast, api, reportError, ACCESS, accessMenu } = app;

  const MASK = "••••••••••••••";

  const tbody = $("#employee-rows");
  const search = $("#search");
  const count = $("#count");
  const deleteDialog = $("#delete-dialog");

  const drafts = new Map();   // employee id -> unsaved access changes
  const revealed = new Set(); // employee ids whose password is showing
  let query = "";
  let pendingDelete = null;

  let employees = [];
  let loaded = false;
  const passwords = new Map(); // employee id -> password text fetched from the server on request
  const findEmployee = (id) => employees.find((e) => e.id === id);
  const sameAccess = (a, b) => ACCESS.every(({ key }) => Boolean(a[key]) === Boolean(b[key]));

  /* ---------- Rendering ---------- */

  function rowHtml(emp) {
    const name = escapeHtml(emp.name);
    const shown = revealed.has(emp.id);
    const dirty = drafts.has(emp.id);
    const access = drafts.get(emp.id) || emp.access;

    return `
      <tr data-id="${escapeHtml(emp.id)}">
        <td class="cell-name">${name}</td>
        <td>${escapeHtml(emp.email)}</td>
        <td>
          <span class="pw">
            <span class="pw__text">${shown && passwords.has(emp.id) ? escapeHtml(passwords.get(emp.id)) : MASK}</span>
            <button class="icon-btn" type="button" data-action="toggle-password" aria-pressed="${shown}" aria-label="${shown ? "Hide" : "Show"} password for ${name}">${icon(shown ? "eyeOff" : "eye", 15)}</button>
          </span>
        </td>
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
    const total = employees.length;
    const noun = total === 1 ? "Employee" : "Employees";
    count.textContent = query.trim() ? `${shown} of ${total} ${noun}` : `${total} ${noun}`;
  }

  function render() {
    const list = employees.filter(matches);
    if (list.length) {
      tbody.innerHTML = list.map(rowHtml).join("");
    } else {
      const text = !loaded
        ? "Loading employees…"
        : employees.length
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
      case "toggle-password":
        if (revealed.has(emp.id)) {
          revealed.delete(emp.id);
          passwords.delete(emp.id);
        } else {
          try {
            passwords.set(emp.id, (await api.get(`/employees/${emp.id}/password`)).password);
          } catch (error) {
            reportError(error);
            break;
          }
          revealed.add(emp.id);
        }
        renderRow(emp.id, '[data-action="toggle-password"]');
        break;

      case "save": {
        const draft = drafts.get(emp.id);
        if (!draft) return;
        try {
          const saved = (await api.put(`/employees/${emp.id}/access`, { access: draft })).employee;
          Object.assign(emp, saved);
        } catch (error) {
          reportError(error);
          return;
        }
        drafts.delete(emp.id);
        renderRow(emp.id);
        toast(ACCESS.some(({ key }) => emp.access[key])
          ? `Access updated for ${emp.name}.`
          : `Access updated for ${emp.name}. This account is now restricted and can't sign in.`);
        break;
      }

      case "undo":
        drafts.delete(emp.id);
        renderRow(emp.id);
        break;

      case "delete":
        pendingDelete = emp.id;
        $("#delete-text").textContent = `${emp.name} (${emp.email}) will lose access to the workspace. The account is moved to the Archive, where you can restore it or delete it permanently.`;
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
      await api.del(`/employees/${emp.id}`);
    } catch (error) {
      reportError(error);
      return;
    }
    employees.splice(employees.indexOf(emp), 1);
    drafts.delete(emp.id);
    revealed.delete(emp.id);
    passwords.delete(emp.id);
    render();
    toast(`${emp.name} was moved to the Archive.`);
  });

  /* ---------- Search ---------- */

  search.addEventListener("input", () => {
    query = search.value;
    render();
  });

  // Adding employees happens on register.html (the Add Employee button links there).

  accessMenu.bind(tbody);
  render();
  api.get("/employees")
    .then((data) => { employees = data.employees; loaded = true; render(); })
    .catch((error) => { loaded = true; render(); reportError(error); });
})();
