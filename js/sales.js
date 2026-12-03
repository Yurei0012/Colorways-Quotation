/* Inventory sales report. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app || !document.querySelector("#sales-report")) return;
  const { $, api, escapeHtml, reportError } = app;

  const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
  const plural = (count, word) => `${count.toLocaleString()} ${word}${count === 1 ? "" : "s"}`;
  const pad = (value) => String(value).padStart(2, "0");

  function dayLabel(value) {
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime())
      ? value
      : new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(date);
  }

  function render(report) {
    const summary = report.summary;
    const { from, to } = report.range;
    $("#sales-revenue").textContent = peso.format(summary.revenue);
    $("#sales-range-note").textContent = from || to
      ? `${from ? dayLabel(from) : "Beginning"} – ${to ? dayLabel(to) : "Today"}`
      : "All time";
    $("#sales-orders").textContent = summary.orders.toLocaleString();
    $("#sales-units-note").textContent = `${plural(summary.units, "unit")} sold`;
    $("#sales-month-revenue").textContent = peso.format(summary.thisMonth.revenue);
    $("#sales-month-orders").textContent = plural(summary.thisMonth.orders, "ordered quotation");

    $("#sales-items-count").textContent = `Sales by item · ${plural(report.items.length, "item")}`;
    $("#sales-items").innerHTML = report.items.length
      ? report.items.map((item) => `
          <tr>
            <td>${escapeHtml(item.name)}</td>
            <td>${escapeHtml(item.sku || "—")}</td>
            <td>${item.units.toLocaleString()} ${escapeHtml(item.uom)}</td>
            <td class="num">${escapeHtml(peso.format(item.revenue))}</td>
          </tr>`).join("")
      : '<tr><td colspan="4" class="sales-empty">No ordered quotations in this period yet.</td></tr>';

    $("#sales-orders-count").textContent =
      `Ordered quotations · ${plural(summary.orders, "quotation")}${summary.orders > report.orders.length ? " (latest 100 shown)" : ""}`;
    $("#sales-order-rows").innerHTML = report.orders.length
      ? report.orders.map((order) => `
          <tr>
            <td><a href="savedquotations.php">QT-${escapeHtml(order.quotationNo)}</a></td>
            <td>${escapeHtml(order.company || order.client)}</td>
            <td>${escapeHtml(dayLabel(order.date))}</td>
            <td><span class="sales-status">${escapeHtml(order.status)}</span></td>
            <td class="num">${escapeHtml(peso.format(order.total))}</td>
          </tr>`).join("")
      : '<tr><td colspan="5" class="sales-empty">No ordered quotations in this period.</td></tr>';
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
    fromInput.value = "";
    toInput.value = "";
    load();
  });
  $("#sales-export-pdf").addEventListener("click", async () => {
    const query = new URLSearchParams();
    if (fromInput.value) query.set("from", fromInput.value);
    if (toInput.value) query.set("to", toInput.value);
    try {
      await api.download("GET", `/sales/pdf${query.toString() ? `?${query}` : ""}`, undefined, `SalesReport_${new Date().getFullYear()}-${pad(new Date().getMonth() + 1)}-${pad(new Date().getDate())}.pdf`);
    } catch (error) {
      reportError(error, "Could not export the sales report.");
    }
  });

  load();
  window.setInterval(() => {
    if (!document.hidden) load(fromInput.value, toInput.value);
  }, 60_000);
})();
