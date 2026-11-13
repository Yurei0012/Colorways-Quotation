(() => {
  "use strict";

  const { $, api, escapeHtml, reportError } = window.Colorways;
  const currency = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });

  function formatDate(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
  }

  function renderLogs(logs) {
    const host = $("#dashboard-logs");
    if (!logs.length) {
      host.innerHTML = '<p class="dashboard-empty">No activity has been recorded yet.</p>';
      return;
    }
    host.innerHTML = logs.map((log) => `
      <article class="dashboard-log">
        <span class="dashboard-log__marker${log.actorRole === "employee" ? " dashboard-log__marker--employee" : ""}" aria-hidden="true"></span>
        <div class="dashboard-log__body">
          <div class="dashboard-log__line">
            <strong>${escapeHtml(log.activity)}</strong>
            <time datetime="${escapeHtml(log.at)}">${escapeHtml(formatDate(log.at))}</time>
          </div>
          <p>${escapeHtml(log.employee)} <span>·</span> ${escapeHtml(log.module)}</p>
          ${log.detail ? `<p class="dashboard-log__detail">${escapeHtml(log.detail)}</p>` : ""}
        </div>
      </article>`).join("");
  }

  function renderQuotations(quotations) {
    const host = $("#dashboard-quotations");
    if (!quotations.length) {
      host.innerHTML = '<tr><td class="dashboard-empty" colspan="4">No saved quotations yet.</td></tr>';
      return;
    }
    host.innerHTML = quotations.map((quotation) => `
      <tr>
        <td><a class="dashboard-quote-link" href="savedquotations.php">${escapeHtml(`QT-${quotation.quotationNo}`)}</a><time>${escapeHtml(formatDate(quotation.savedAt))}</time></td>
        <td><span class="dashboard-quote-company">${escapeHtml(quotation.company || quotation.client)}</span><small>${escapeHtml(quotation.client)}</small></td>
        <td><span class="dashboard-statuses"><span class="dashboard-status dashboard-status--${escapeHtml(String(quotation.status).toLowerCase().replaceAll(" ", "-"))}">${escapeHtml(quotation.status)}</span>${quotation.deliveryStatus ? `<span class="dashboard-status dashboard-status--${escapeHtml(quotation.deliveryStatus.toLowerCase())}">${escapeHtml(quotation.deliveryStatus)}</span>` : ""}</span></td>
        <td class="dashboard-table__amount">${escapeHtml(currency.format(quotation.total))}</td>
      </tr>`).join("");
  }

  function renderSales(sales) {
    if (!sales) return;   // an older backend without the sales report
    const s = sales.summary;
    const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
    $("#sales-total").textContent = currency.format(s.revenue);
    $("#sales-total-note").textContent = `${plural(s.orders, "ordered quotation")} · ${plural(s.units, "unit")} sold`;
    $("#sales-month").textContent = currency.format(s.thisMonth.revenue);
    $("#sales-month-note").textContent = plural(s.thisMonth.orders, "ordered quotation") + " this month";
    $("#sales-orders").textContent = s.orders.toLocaleString();
    $("#sales-orders-note").textContent = plural(s.units, "unit") + " sold";
    $("#sales-delivered").textContent = currency.format(s.delivered.revenue);
    $("#sales-delivered-note").textContent = plural(s.delivered.orders, "delivered quotation");
    $("#sales-awaiting").textContent = currency.format(s.awaiting.revenue);
    $("#sales-awaiting-note").textContent = plural(s.awaiting.orders, "quotation") + " approved or sent";
    $("#dashboard-sales-items").innerHTML = sales.topItems.length
      ? sales.topItems.map((item) => `
        <tr>
          <td><span class="dashboard-quote-company">${escapeHtml(item.name)}</span><small>${escapeHtml(item.sku || "No SKU")}</small></td>
          <td>${item.units.toLocaleString()} ${escapeHtml(item.uom)}</td>
          <td class="dashboard-table__amount">${escapeHtml(currency.format(item.revenue))}</td>
        </tr>`).join("")
      : '<tr><td class="dashboard-empty" colspan="3">No ordered quotations yet. Sales appear here once a quotation is approved.</td></tr>';
  }

  function render(data) {
    const { inventory } = data;
    renderSales(data.sales);
    $("#inventory-items").textContent = inventory.items.toLocaleString();
    $("#inventory-in-stock").textContent = `${inventory.inStock.toLocaleString()} item${inventory.inStock === 1 ? "" : "s"} currently in stock`;
    $("#inventory-low-stock").textContent = inventory.lowStock.toLocaleString();
    $("#inventory-out-of-stock").textContent = inventory.outOfStock.toLocaleString();
    $("#inventory-out-of-stock-note").textContent = inventory.outOfStock
      ? `${inventory.outOfStock.toLocaleString()} item${inventory.outOfStock === 1 ? "" : "s"} need restocking`
      : "No items need restocking";
    $("#inventory-stock-value").textContent = currency.format(inventory.stockValue);
    renderLogs(data.logs);
    renderQuotations(data.quotations);
  }

  let dashboardEndpointSupported = null;

  async function getDashboardData(background) {
    const options = background ? { background: true } : undefined;
    if (dashboardEndpointSupported !== false) {
      try {
        const data = await api.get("/dashboard", options);
        dashboardEndpointSupported = true;
        return data;
      } catch (error) {
        if (error.status !== 404) throw error;
        dashboardEndpointSupported = false;
      }
    }

    const [inventoryData, logsData, quotationsData, employeesData] = await Promise.all([
      api.get("/inventory", options),
      api.get("/logs", options),
      api.get("/quotations", options),
      api.get("/employees", options),
    ]);
    const items = inventoryData.items;
    const employeeActors = new Set(employeesData.employees.flatMap((employee) => [employee.name, employee.email]
      .filter(Boolean).map((actor) => actor.toLocaleLowerCase())));

    return {
      inventory: {
        items: items.length,
        inStock: items.filter((item) => Number(item.stock) > 0).length,
        lowStock: items.filter((item) => Number(item.stock) > 0 && Number(item.stock) <= Number(item.threshold)).length,
        outOfStock: items.filter((item) => Number(item.stock) <= 0).length,
        stockValue: items.reduce((total, item) => total + Number(item.stock) * Number(item.supplierPrice || 0), 0),
      },
      logs: logsData.logs.map((log) => ({
        ...log,
        actorRole: log.actorRole || (employeeActors.has(log.employee.toLocaleLowerCase()) ? "employee" : "admin"),
      })),
      quotations: quotationsData.quotations
        .sort((a, b) => new Date(b.savedAt || b.savedDate || b.createdAt).getTime() - new Date(a.savedAt || a.savedDate || a.createdAt).getTime())
        .slice(0, 10)
        .map((quotation) => ({ ...quotation, savedAt: quotation.savedAt || quotation.savedDate || quotation.createdAt })),
    };
  }

  let loading = false;
  let hasRendered = false;
  let lastError = "";

  async function load(background = false) {
    if (loading) return;
    loading = true;
    try {
      render(await getDashboardData(background));
      hasRendered = true;
      lastError = "";
    } catch (error) {
      if (!hasRendered) {
        $("#dashboard-logs").innerHTML = '<p class="dashboard-empty">Dashboard data could not be loaded.</p>';
        $("#dashboard-quotations").innerHTML = '<tr><td class="dashboard-empty" colspan="4">Dashboard data could not be loaded.</td></tr>';
      }
      if (error.message !== lastError) reportError(error, "Could not load dashboard data.");
      lastError = error.message;
    } finally {
      loading = false;
    }
  }

  load();
  window.addEventListener("focus", () => load(true));
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) load(true);
  });
  window.setInterval(() => {
    if (!document.hidden) load(true);
  }, 60_000);
})();
