/* Log page — activity table, search, entry details and PDF export. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return; // app.js bailed out because nobody is signed in
  const { $, icon, escapeHtml, toast, api, reportError } = app;
  let logs = [];
  let categories = [];
  let employeeTotal = 0;
  let loaded = false;

  const tbody = $("#log-rows");
  const search = $("#search");
  const count = $("#count");
  const dialog = $("#details-dialog");

  let query = "";
  let openEntry = null;

  const pad = (n) => String(n).padStart(2, "0");

  function parts(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return { date: "—", time: "" };
    return {
      date: `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`,
      time: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
    };
  }

  const findEntry = (id) => logs.find((entry) => entry.id === id);

  const ctl = {
    category: $("#filter-category"), employee: $("#filter-employee"), module: $("#filter-module"),
    from: $("#filter-from"), to: $("#filter-to"), sort: $("#filter-sort"),
  };

  function matches(entry) {
    if (ctl.category.value !== "all" && entry.category !== ctl.category.value) return false;
    if (ctl.employee.value !== "all" && entry.employee !== ctl.employee.value) return false;
    if (ctl.module.value !== "all" && entry.module !== ctl.module.value) return false;
    const day = localDay(entry.at);
    if (ctl.from.value && day < ctl.from.value) return false;
    if (ctl.to.value && day > ctl.to.value) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const { date, time } = parts(entry.at);
    return [entry.employee, entry.activity, entry.module, entry.category, entry.detail, date, time]
      .some((field) => String(field).toLowerCase().includes(q));
  }

  function localDay(iso) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function sorted(list) {
    const by = ctl.sort.value;
    if (by === "oldest") return list.sort((a, b) => new Date(a.at) - new Date(b.at));
    if (by === "person") return list.sort((a, b) => a.employee.localeCompare(b.employee) || new Date(b.at) - new Date(a.at));
    if (by === "activity") return list.sort((a, b) => a.activity.localeCompare(b.activity) || new Date(b.at) - new Date(a.at));
    return list.sort((a, b) => new Date(b.at) - new Date(a.at));
  }

  function fillFilters() {
    const keep = { category: ctl.category.value, employee: ctl.employee.value, module: ctl.module.value };
    const options = (select, first, values) => {
      select.innerHTML = `<option value="all">${first}</option>` + values.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
    };
    options(ctl.category, "All activity", categories.filter((c) => logs.some((l) => l.category === c)));
    options(ctl.employee, "Everyone", [...new Set(logs.map((l) => l.employee))].sort());
    options(ctl.module, "All modules", [...new Set(logs.map((l) => l.module))].sort());
    Object.entries(keep).forEach(([key, value]) => { if ([...ctl[key].options].some((o) => o.value === value)) ctl[key].value = value; });
  }

  function rowHtml(entry) {
    const { date, time } = parts(entry.at);
    const activity = escapeHtml(entry.activity);
    return `
      <tr data-id="${escapeHtml(entry.id)}">
        <td class="cell-name">${escapeHtml(entry.employee)}</td>
        <td><span class="stamp"><span>${date}</span><span>${time}</span></span></td>
        <td>
          <span class="activity">
            ${activity}
            <button class="icon-btn" type="button" data-action="details" aria-label="View details for ${activity}">${icon("eye", 15)}</button>
          </span>
        </td>
        <td><span class="badge badge--type">${escapeHtml(entry.category || "Other")}</span></td>
        <td>${escapeHtml(entry.module)}</td>
        <td class="col-center"><button class="text-btn text-btn--link" type="button" data-action="details">View details</button></td>
        <td class="col-center"><button class="text-btn text-btn--link" type="button" data-action="export">Export PDF</button></td>
      </tr>`;
  }

  function render() {
    const list = sorted(logs.filter(matches));

    if (list.length) {
      tbody.innerHTML = list.map(rowHtml).join("");
    } else {
      const text = !loaded ? "Loading activity…" : logs.length ? `No activity matches “${query.trim()}”.` : "No activity recorded yet.";
      tbody.innerHTML = `<tr><td class="empty" colspan="7">${escapeHtml(text)}</td></tr>`;
    }

    count.textContent = `${list.length} of ${logs.length} ${logs.length === 1 ? "entry" : "entries"} · ${employeeTotal} ${employeeTotal === 1 ? "Employee" : "Employees"}`;
  }

  /* ---------- Details dialog ---------- */

  function showDetails(entry) {
    const { date, time } = parts(entry.at);
    openEntry = entry;
    $("#d-employee").textContent = entry.employee;
    $("#d-category").textContent = entry.category || "Other";
    $("#d-time").textContent = `${date} ${time}`.trim();
    $("#d-activity").textContent = entry.activity;
    $("#d-module").textContent = entry.module;
    $("#d-detail").textContent = entry.detail || "No further details recorded.";
    dialog.showModal();
  }

  /* ---------- PDF export ---------- */

  async function exportEntry(entry) {
    try {
      await api.download("POST", "/logs/pdf", { ids: [entry.id] }, `colorways-log-${entry.id}.pdf`);
      toast("Log entry exported as PDF.");
    } catch (error) {
      reportError(error, "Could not export this log entry.");
    }
  }

  $("#export-all").addEventListener("click", async (event) => {
    const list = sorted(logs.filter(matches));
    if (!list.length) { toast("Nothing to export."); return; }
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await api.download("POST", "/logs/pdf", { ids: list.map((entry) => entry.id) },
        `ActivityLog_${localDay(new Date().toISOString())}.pdf`);
      toast(`Exported ${list.length} ${list.length === 1 ? "entry" : "entries"} to PDF.`);
    } catch (error) {
      reportError(error, "Could not export the activity log.");
    } finally {
      button.disabled = false;
    }
  });

  /* ---------- Events ---------- */

  tbody.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const entry = findEntry(button.closest("tr").dataset.id);
    if (!entry) return;

    if (button.dataset.action === "details") showDetails(entry);
    else if (button.dataset.action === "export") exportEntry(entry);
  });

  $("#d-export").addEventListener("click", () => {
    if (openEntry) exportEntry(openEntry);
  });

  search.addEventListener("input", () => {
    query = search.value;
    render();
  });
  Object.values(ctl).forEach((control) => control.addEventListener("input", render));
  $("#filter-reset").addEventListener("click", () => {
    Object.values(ctl).forEach((control) => { control.value = control.tagName === "SELECT" ? control.options[0].value : ""; });
    search.value = ""; query = "";
    render();
  });

  render();
  Promise.all([api.get("/logs"), api.get("/employees")])
    .then(([l, e]) => { logs = l.logs; categories = l.categories; employeeTotal = e.employees.length; loaded = true; fillFilters(); render(); })
    .catch((error) => { loaded = true; render(); reportError(error); });
})();