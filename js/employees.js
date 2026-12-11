/* Employees page — list on the left, registration on the right; access editing, password reset, delete. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return; // app.js bailed out because nobody is signed in
  const { $, $$, icon, escapeHtml, toast, api, reportError, refreshNotifications, ACCESS, accessMenu, isPersonName, PERSON_NAME_ERROR, confirm: askConfirm, choose: askChoice } = app;

  const tbody = $("#employee-rows");
  const search = $("#search");
  const count = $("#count");
  const deleteDialog = $("#delete-dialog");
  const accessDialog = $("#employee-access-dialog");
  const accessForm = $("#employee-access-form");
  const bulkAccessMenu = $("#employee-bulk-access-menu");
  const notificationTarget = app.takeNotificationTarget("employee");

  const drafts = new Map();   // employee id -> unsaved access changes
  let query = "";
  let pendingDelete = null;
  const selectedIds = new Set();
  const processedSettingsAccessBoxes = new WeakSet();
  let registerKey = "";

  document.addEventListener("change", async (event) => {
    const box = event.target.closest('input[data-access="settings"]');
    if (!box) return;
    const menu = box.closest("[data-access-menu]");
    if (!box.checked) {
      if (menu) menu.dataset.databaseBackup = "false";
      return;
    }
    if (processedSettingsAccessBoxes.has(box)) return;

    event.stopImmediatePropagation();
    const subject = box.closest("#employee-bulk-access-menu") && selectedIds.size > 1
      ? "these employees"
      : "this employee";
    const choice = await askChoice({
      title: "Database backup access",
      message: `Allow ${subject} to download database backups? Choosing No keeps Settings access enabled without database backup permission.`,
      noText: "No",
      yesText: "Yes",
      cancelText: "Cancel",
    });
    if (choice === "cancel") box.checked = false;
    if (menu) menu.dataset.databaseBackup = choice === "yes" ? "true" : "false";
    processedSettingsAccessBoxes.add(box);
    box.dispatchEvent(new Event("change", { bubbles: true }));
    processedSettingsAccessBoxes.delete(box);
  }, true);

  let employees = [];
  let loaded = false;
  const findEmployee = (id) => employees.find((e) => e.id === id);
  const sameAccess = (a, b) => ACCESS.every(({ key }) => Boolean(a[key]) === Boolean(b[key]))
    && Boolean(a.databaseBackup) === Boolean(b.databaseBackup);

  /* ---------- Rendering ---------- */

  function rowHtml(emp) {
    const name = escapeHtml(emp.name);
    const dirty = drafts.has(emp.id);
    const access = drafts.get(emp.id) || emp.access;

    return `
      <tr data-id="${escapeHtml(emp.id)}">
        <td class="col-center select-col"><input type="checkbox" data-select-id="${escapeHtml(emp.id)}" aria-label="Select ${name}"${selectedIds.has(String(emp.id)) ? " checked" : ""}></td>
        <td class="cell-name">${name}</td>
        <td>${escapeHtml(emp.email)}</td>
        <td><span class="muted">Not visible</span></td>
        <td>${accessMenu.html(access, { id: `access-${emp.id}`, owner: emp.name })}</td>
        <td>
          <div class="row-actions">
            <button class="text-btn text-btn--save" type="button" data-action="save"${dirty ? "" : " disabled"}>${icon("check", 12)} Save</button>
          </div>
        </td>
        <td class="col-center">
          <div class="row-actions">
            <button class="text-btn" type="button" data-action="reset-password">Reset password</button>
            <button class="icon-action icon-action--danger" type="button" data-action="delete" aria-label="Delete employee ${name}">${icon("trash", 16)}</button>
          </div>
        </td>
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
          : "No employees yet. Register one with the form on the right.";
      tbody.innerHTML = `<tr><td class="empty" colspan="7">${escapeHtml(text)}</td></tr>`;
    }
    updateCount(list.length);
    syncSelection();
  }

  function syncSelection() {
    const filteredIds = employees.filter(matches).map((employee) => String(employee.id));
    const selected = filteredIds.filter((id) => selectedIds.has(id)).length;
    const selectAll = $("#employee-select-all");
    selectAll.checked = filteredIds.length > 0 && selected === filteredIds.length;
    selectAll.indeterminate = selected > 0 && selected < filteredIds.length;
    $("#employee-selected-count").textContent = `${selectedIds.size} selected`;
    $("#employee-bulk-bar").hidden = selectedIds.size === 0;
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

    const draft = {
      ...(drafts.get(emp.id) || emp.access),
      [box.dataset.access]: box.checked,
      databaseBackup: box.closest("[data-access-menu]").dataset.databaseBackup === "true",
    };
    if (sameAccess(draft, emp.access)) drafts.delete(emp.id);
    else drafts.set(emp.id, draft);

    const dirty = drafts.has(emp.id);
    $('[data-action="save"]', tr).disabled = !dirty;
  });

  tbody.addEventListener("click", async (event) => {
    const checkbox = event.target.closest("[data-select-id]");
    if (checkbox) {
      event.stopPropagation();
      if (checkbox.checked) selectedIds.add(String(checkbox.dataset.selectId));
      else selectedIds.delete(String(checkbox.dataset.selectId));
      syncSelection();
      return;
    }
    const button = event.target.closest("[data-action]");
    if (!button || button.disabled) return;
    const emp = findEmployee(button.closest("tr").dataset.id);
    if (!emp) return;

    switch (button.dataset.action) {
      case "reset-password": {
        button.disabled = true;
        try {
          const result = await api.post(`/employees/${emp.id}/password-reset`);
          await refreshNotifications();
          if (result.emailStatus === "sent") {
            toast(`A temporary password was e-mailed to ${emp.email}. They must change it when they sign in.`, 5000);
          } else {
            $("#credentials-lead").textContent = result.emailStatus === "console"
              ? "E-mail sending is switched off, so nothing was sent. Give this temporary password to the employee."
              : `The password was reset, but the e-mail could not be sent (${result.emailError}). Give this temporary password to the employee.`;
            $("#cred-user").textContent = emp.email;
            $("#cred-pass").textContent = result.tempPassword;
            $("#credentials-dialog").showModal();
          }
        } catch (error) {
          reportError(error);
        } finally {
          button.disabled = false;
        }
        break;
      }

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

      case "delete":
        pendingDelete = emp.id;
        $("#delete-text").textContent = `${emp.name} (${emp.email}) will lose access to the workspace. The account is moved to the Archive, where you can restore it or delete it permanently.`;
        deleteDialog.showModal();
        break;
    }
  });

  $("#employee-select-all").addEventListener("change", (event) => {
    employees.filter(matches).forEach((employee) => {
      if (event.target.checked) selectedIds.add(String(employee.id));
      else selectedIds.delete(String(employee.id));
    });
    render();
  });

  $("#employee-deselect-all").addEventListener("click", () => {
    selectedIds.clear();
    render();
  });

  $("#employee-bulk-delete").addEventListener("click", async () => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const confirmed = await askConfirm({
      title: "Archive selected employees?",
      message: `Archive ${ids.length} selected ${ids.length === 1 ? "employee" : "employees"}?`,
      confirmText: "Archive",
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.post("/bulk", { operation: "employee_delete", ids });
    } catch (error) {
      reportError(error);
      return;
    }
    selectedIds.clear();
    employees = employees.filter((employee) => !ids.includes(String(employee.id)));
    render();
    toast(`${ids.length} ${ids.length === 1 ? "employee" : "employees"} moved to the Archive.`);
  });

  $("#employee-bulk-access").addEventListener("click", () => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    $("#employee-access-lead").textContent =
      `Apply the selected workspace access to ${ids.length} ${ids.length === 1 ? "employee" : "employees"}.`;
    bulkAccessMenu.innerHTML = accessMenu.html({}, {
      id: "employee-bulk-access",
      inline: true,
      hint: "No access selected. Selected accounts will be restricted.",
    });
    accessMenu.bind(bulkAccessMenu);
    accessDialog.showModal();
  });

  accessForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const ids = [...selectedIds];
    if (!ids.length) return;
    const access = accessMenu.read($("[data-access-menu]", bulkAccessMenu));
    try {
      await api.post("/bulk", { operation: "employee_access", ids, access });
    } catch (error) {
      reportError(error);
      return;
    }
    const selected = employees.filter((employee) => selectedIds.has(String(employee.id)));
    selected.forEach((employee) => { employee.access = { ...access }; });
    selectedIds.clear();
    accessDialog.close();
    render();
    toast(`Workspace access updated for ${selected.length} ${selected.length === 1 ? "employee" : "employees"}.`);
  });
  accessDialog.querySelectorAll("[data-close]").forEach((button) => {
    button.addEventListener("click", () => accessDialog.close());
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
    render();
    toast(`${emp.name} was moved to the Archive.`);
  });


  /* ---------- Register (right-hand panel) ---------- */

  const form = $("#register-form");
  const emailInput = $("#email");
  const nameInput = $("#name");
  const submit = $("#register");
  const message = $("#form-message");
  const accessHost = $("#access");
  const accountPattern = /[^a-zA-Z0-9@.]/g;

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

  function resetAccessMenu() {
    // Nothing ticked to start with: an account stays restricted until at least one workspace is ticked.
    accessHost.innerHTML = accessMenu.html({}, {
      id: "access-menu",
      inline: true,
      hint: "No access selected. This account will be restricted and can't sign in.",
    });
  }
  resetAccessMenu();
  accessMenu.bind(accessHost);

  function fieldError(input, text) {
    const error = input.closest(".field").querySelector(".field__error");
    if (text) {
      input.setAttribute("aria-invalid", "true");
      error.textContent = text;
      error.hidden = false;
    } else {
      input.removeAttribute("aria-invalid");
      error.textContent = "";
      error.hidden = true;
    }
  }

  form.addEventListener("input", (event) => {
    if (event.target === emailInput || event.target === nameInput) {
      filterInput(event.target, accountPattern);
    }
    if (event.target.matches("[aria-invalid]")) fieldError(event.target, "");
  });

  function showMessage(text, kind) {
    message.textContent = text;
    message.className = `message message--${kind}`;
    message.hidden = false;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    [emailInput, nameInput].forEach((input) => fieldError(input, ""));
    message.hidden = true;

    const email = emailInput.value.trim();
    const name = nameInput.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fieldError(emailInput, "Enter a valid email address.");
    if (!name) fieldError(nameInput, "Enter the employee's name.");
    else if (!isPersonName(name)) fieldError(nameInput, PERSON_NAME_ERROR);
    const firstInvalid = $("[aria-invalid='true']", form);
    if (firstInvalid) { firstInvalid.focus(); return; }

    const access = accessMenu.read($("[data-access-menu]", accessHost));
    const restricted = !Object.values(access).some(Boolean);

    submit.disabled = true;
    $(".btn__label", submit).textContent = "Registering…";
    let result;
    try {
      if (!registerKey) registerKey = api.idempotencyKey();
      result = await api.post("/employees", { name, email, access }, { idempotencyKey: registerKey });
    } catch (error) {
      if (error.status === 409) { fieldError(emailInput, error.message); emailInput.focus(); }
      else showMessage(error.message, "error");
      return;
    } finally {
      submit.disabled = false;
      $(".btn__label", submit).textContent = "Register & e-mail details";
    }

    employees.push(result.employee);
    registerKey = "";
    render();
    form.reset();
    resetAccessMenu();
    emailInput.focus();

    if (result.emailStatus === "sent") {
      toast(`${name} was registered. Account details and a temporary password were e-mailed to ${email}.`, 5000);
    } else {
      $("#credentials-lead").textContent = result.emailStatus === "console"
        ? "E-mail sending is switched off, so nothing was sent. Give these details to the employee."
        : `The account was created, but the e-mail could not be sent (${result.emailError}). Give these details to the employee.`;
      $("#cred-user").textContent = email;
      $("#cred-pass").textContent = result.tempPassword;
      $("#credentials-dialog").showModal();
    }
    if (restricted) toast(`${name} has no workspace access yet, so the account is restricted.`, 5000);
  });

  $("#cred-copy").addEventListener("click", async () => {
    const text = `Username: ${$("#cred-user").textContent}\nTemporary password: ${$("#cred-pass").textContent}`;
    try { await navigator.clipboard.writeText(text); toast("Copied."); } catch (_) { toast("Select the text and copy it manually."); }
  });

  /* ---------- Search ---------- */

  search.addEventListener("input", () => {
    query = search.value;
    render();
  });

  accessMenu.bind(tbody);
  render();
  api.get("/employees")
    .then((data) => {
      employees = data.employees;
      loaded = true;
      render();
      if (notificationTarget) {
        const row = [...tbody.querySelectorAll("tr[data-id]")].find((item) => item.dataset.id === notificationTarget.id);
        app.highlightNotification(row);
      }
    })
    .catch((error) => { loaded = true; render(); reportError(error); });
})();