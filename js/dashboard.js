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
    // Dashboard preview: only the five most recent entries (the list arrives most-recent-first).
    const recent = logs.slice(0, 5);
    if (!recent.length) {
      host.innerHTML = '<p class="dashboard-empty">No activity has been recorded yet.</p>';
      return;
    }
    host.innerHTML = recent.map((log) => `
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
    // Preview shows only the five most recently saved (list arrives newest-first).
    host.innerHTML = quotations.slice(0, 5).map((quotation) => `
      <tr>
        <td><a class="dashboard-quote-link" href="savedquotations.php">${escapeHtml(`QT-${quotation.quotationNo}`)}</a><time>${escapeHtml(formatDate(quotation.savedAt))}</time></td>
        <td><span class="dashboard-quote-company">${escapeHtml(quotation.company || quotation.client)}</span><small>${escapeHtml(quotation.client)}</small></td>
        <td><span class="dashboard-status">${escapeHtml(quotation.status)}</span></td>
        <td class="dashboard-table__amount">${escapeHtml(currency.format(quotation.total))}</td>
      </tr>`).join("");
  }

  function renderTopSellers(topItems) {
    const host = $("#dashboard-top-sellers");
    const items = Array.isArray(topItems) ? topItems.slice(0, 5) : [];
    if (!items.length) {
      host.innerHTML = '<tr><td class="dashboard-empty" colspan="4">No sales data available yet.</td></tr>';
      return;
    }
    host.innerHTML = items.map((item) => `
      <tr>
        <td>${escapeHtml(item.name || "—")}</td>
        <td>${escapeHtml(item.sku || "—")}</td>
        <td>${Number(item.units || 0).toLocaleString()}</td>
        <td class="dashboard-table__amount">${escapeHtml(currency.format(Number(item.revenue || 0)))}</td>
      </tr>`).join("");
  }

  function render(data) {
    const { inventory } = data;
    $("#inventory-items").textContent = inventory.items.toLocaleString();
    $("#inventory-in-stock").textContent = `${inventory.inStock.toLocaleString()} item${inventory.inStock === 1 ? "" : "s"} currently in stock`;
    $("#inventory-low-stock").textContent = inventory.lowStock.toLocaleString();
    $("#inventory-out-of-stock").textContent = inventory.outOfStock.toLocaleString();
    $("#inventory-out-of-stock-note").textContent = inventory.outOfStock
      ? `${inventory.outOfStock.toLocaleString()} item${inventory.outOfStock === 1 ? "" : "s"} need restocking`
      : "No items need restocking";
    $("#inventory-stock-value").textContent = currency.format(inventory.stockValue);
    const sales = data.sales && data.sales.summary;
    $("#dashboard-sales-revenue").textContent = sales ? currency.format(sales.thisMonth.revenue) : "—";
    $("#dashboard-sales-orders").textContent = sales ? sales.thisMonth.orders.toLocaleString() : "—";
    $("#dashboard-sales-units").textContent = sales ? sales.thisMonth.units.toLocaleString() : "—";
    renderTopSellers(data.sales && data.sales.topItems);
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

    const [inventoryData, logsData, quotationsData, employeesData, salesData] = await Promise.all([
      api.get("/inventory", options),
      api.get("/logs", options),
      api.get("/quotations", options),
      api.get("/employees", options),
      api.get("/sales", options),
    ]);
    const items = inventoryData.items;
    const employeeActors = new Set(employeesData.employees.flatMap((employee) => [employee.name, employee.email]
      .filter(Boolean).map((actor) => actor.toLocaleLowerCase())));

    return {
      sales: { topItems: salesData.topItems || (salesData.items || []).slice(0, 5) },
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
        .slice(0, 5)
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