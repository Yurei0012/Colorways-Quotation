/* Log page — activity table, search, entry details, single-entry CSV export. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return; // app.js bailed out because nobody is signed in
  const { $, icon, escapeHtml, toast, api, reportError } = app;
  let logs = [];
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

  function matches(entry) {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const { date, time } = parts(entry.at);
    return [entry.employee, entry.activity, entry.module, date, time]
      .some((field) => String(field).toLowerCase().includes(q));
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
        <td>${escapeHtml(entry.module)}</td>
        <td class="col-center"><button class="text-btn text-btn--link" type="button" data-action="details">View details</button></td>
        <td class="col-center"><button class="text-btn text-btn--link" type="button" data-action="export">Export entry</button></td>
      </tr>`;
  }

  function render() {
    const list = logs
      .filter(matches)
      .sort((a, b) => new Date(b.at) - new Date(a.at));

    if (list.length) {
      tbody.innerHTML = list.map(rowHtml).join("");
    } else {
      const text = !loaded ? "Loading activity…" : logs.length ? `No activity matches “${query.trim()}”.` : "No activity recorded yet.";
      tbody.innerHTML = `<tr><td class="empty" colspan="6">${escapeHtml(text)}</td></tr>`;
    }

    const total = employeeTotal;
    count.textContent = `${total} ${total === 1 ? "Employee" : "Employees"}`;
  }

  /* ---------- Details dialog ---------- */

  function showDetails(entry) {
    const { date, time } = parts(entry.at);
    openEntry = entry;
    $("#d-employee").textContent = entry.employee;
    $("#d-time").textContent = `${date} ${time}`.trim();
    $("#d-activity").textContent = entry.activity;
    $("#d-module").textContent = entry.module;
    $("#d-detail").textContent = entry.detail || "No further details recorded.";
    dialog.showModal();
  }

  /* ---------- Export one entry as CSV ---------- */

  // Quote every cell, and neutralise cells a spreadsheet would run as a formula.
  function csvCell(value) {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  function exportEntry(entry) {
    const { date, time } = parts(entry.at);
    const rows = [
      ["Employee Name", "Date", "Time", "Activity", "Module", "Details"],
      [entry.employee, date, time, entry.activity, entry.module, entry.detail || ""],
    ];
    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = `colorways-log-${entry.id}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    toast("Entry exported.");
  }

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

  render();
  Promise.all([api.get("/logs"), api.get("/employees")])
    .then(([l, e]) => { logs = l.logs; employeeTotal = e.employees.length; loaded = true; render(); })
    .catch((error) => { loaded = true; render(); reportError(error); });
})();
