/* Inventory › Sales Report. Sales = quotations that were ordered (Approved, Sent, Delivered). */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app || !document.querySelector("#sales-report")) return;
  const { $, api, escapeHtml, reportError } = app;

  const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
  const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
  const pad = (n) => String(n).padStart(2, "0");
  const dayLabel = (iso) => {
    const d = new Date(`${iso}T00:00:00`);
    return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(d);
  };
  const statusClass = (s) => `saved-status saved-status--${String(s).toLowerCase().replaceAll(" ", "-")}`;

  function render(report) {
    const s = report.summary;
    $("#sales-revenue").textContent = peso.format(s.revenue);
    const { from, to } = report.range;
    $("#sales-range-note").textContent = from || to
      ? `${from ? dayLabel(from) : "Start"} – ${to ? dayLabel(to) : "today"}`
      : "All time";
    $("#sales-orders").textContent = s.orders.toLocaleString();
    $("#sales-units-note").textContent = `${plural(s.units, "unit")} sold`;
    $("#sales-delivered").textContent = peso.format(s.delivered.revenue);
    $("#sales-delivered-note").textContent = plural(s.delivered.orders, "delivered quotation");
    $("#sales-awaiting").textContent = peso.format(s.awaiting.revenue);
    $("#sales-awaiting-note").textContent = plural(s.awaiting.orders, "quotation") + " approved or sent, not yet delivered";

    $("#sales-items-count").textContent = `Sales by item · ${plural(report.items.length, "item")}`;
    $("#sales-items").innerHTML = report.items.length
      ? report.items.map((i) => `<tr><td>${escapeHtml(i.name)}</td><td>${escapeHtml(i.sku || "—")}</td><td>${i.units.toLocaleString()} ${escapeHtml(i.uom)}</td><td class="num">${escapeHtml(peso.format(i.revenue))}</td></tr>`).join("")
      : `<tr><td colspan="4" class="sales-empty">No ordered quotations in this period yet.</td></tr>`;

    $("#sales-orders-count").textContent = `Ordered quotations · ${plural(s.orders, "quotation")}${s.orders > report.orders.length ? " (latest 100 shown)" : ""}`;
    $("#sales-order-rows").innerHTML = report.orders.length
      ? report.orders.map((o) => `<tr><td><a href="savedquotations.php">QT-${escapeHtml(o.quotationNo)}</a></td><td>${escapeHtml(o.company || o.client)}</td><td>${escapeHtml(dayLabel(o.date))}</td><td><span class="saved-statuses"><span class="${escapeHtml(statusClass(o.status))}">${escapeHtml(o.status)}</span>${o.deliveryStatus ? `<span class="${escapeHtml(statusClass(o.deliveryStatus))}">${escapeHtml(o.deliveryStatus)}</span>` : ""}</span></td><td class="num">${escapeHtml(peso.format(o.total))}</td></tr>`).join("")
      : `<tr><td colspan="5" class="sales-empty">Nothing to show.</td></tr>`;
  }

  async function load(from = "", to = "") {
    const query = new URLSearchParams();
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    try {
      render(await api.get(`/sales${query.toString() ? `?${query}` : ""}`));
    } catch (error) {
      reportError(error, "Could not load the sales report.");
    }
  }

  const fromInput = $("#sales-from");
  const toInput = $("#sales-to");
  $("#sales-filter").addEventListener("submit", (event) => {
    event.preventDefault();
    load(fromInput.value, toInput.value);
  });
  $("#sales-month").addEventListener("click", () => {
    const now = new Date();
    fromInput.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
    toInput.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate())}`;
    load(fromInput.value, toInput.value);
  });
  $("#sales-all").addEventListener("click", () => {
    fromInput.value = toInput.value = "";
    load();
  });
  $("#sales-export-pdf").addEventListener("click", async () => {
    const query = new URLSearchParams();
    if (fromInput.value) query.set("from", fromInput.value);
    if (toInput.value) query.set("to", toInput.value);
    try {
      await api.download("GET", `/sales/pdf${query.toString() ? `?${query}` : ""}`, undefined, "Sales-Report.pdf");
    } catch (error) {
      reportError(error, "Could not export the sales report.");
    }
  });

  load();
  window.setInterval(() => { if (!document.hidden) load(fromInput.value, toInput.value); }, 60_000);
})();
