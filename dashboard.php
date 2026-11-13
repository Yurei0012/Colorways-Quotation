<?php
require __DIR__ . '/includes/layout.php';
page_start(['title' => 'Dashboard', 'page' => 'dashboard', 'role' => 'admin', 'crumb' => 'Dashboard',
    'css' => 'dashboard.css', 'js' => 'dashboard.js']);
?>
    <main class="content dashboard">
      <div class="dashboard__heading">
        <div class="dashboard__title">
          <span class="dashboard__title-icon"><i data-icon="grid" data-size="24"></i></span>
          <div>
            <h1>Dashboard</h1>
            <p>Inventory, activity, and saved quotations at a glance.</p>
          </div>
        </div>
        <div class="page-actions">
          <a class="button button--ghost" href="quotation.php">New Quotation</a>
          <a class="button" href="inventory.php">+ Add Item</a>
        </div>
      </div>

      <section class="dashboard__stats" aria-label="Inventory summary">
        <article class="dashboard-stat dashboard-stat--red">
          <div class="dashboard-stat__label"><span class="dashboard-stat__icon"><i data-icon="list"></i></span><span>Inventory Items</span><i class="dashboard-stat__dot"></i></div>
          <strong id="inventory-items" class="dashboard-stat__value">—</strong>
          <p id="inventory-in-stock">Loading inventory…</p>
        </article>
        <article class="dashboard-stat dashboard-stat--yellow">
          <div class="dashboard-stat__label"><span class="dashboard-stat__icon"><i data-icon="box"></i></span><span>Low Stock</span><i class="dashboard-stat__dot"></i></div>
          <strong id="inventory-low-stock" class="dashboard-stat__value">—</strong>
          <p>Items at or below their alert threshold</p>
        </article>
        <article class="dashboard-stat dashboard-stat--alert">
          <div class="dashboard-stat__label"><span class="dashboard-stat__icon"><i data-icon="archive"></i></span><span>Out of Stock</span><i class="dashboard-stat__dot"></i></div>
          <strong id="inventory-out-of-stock" class="dashboard-stat__value">—</strong>
          <p id="inventory-out-of-stock-note">Items that need restocking</p>
        </article>
        <article class="dashboard-stat dashboard-stat--blue">
          <div class="dashboard-stat__label"><span class="dashboard-stat__icon"><i data-icon="database"></i></span><span>Stock Value</span><i class="dashboard-stat__dot"></i></div>
          <strong id="inventory-stock-value" class="dashboard-stat__value">—</strong>
          <p>On-hand quantity × supplier cost</p>
        </article>
      </section>

      <section class="dashboard__stats" aria-label="Sales summary">
        <article class="dashboard-stat dashboard-stat--blue">
          <div class="dashboard-stat__label"><span class="dashboard-stat__icon"><i data-icon="database"></i></span><span>Total Sales</span><i class="dashboard-stat__dot"></i></div>
          <strong id="sales-total" class="dashboard-stat__value">—</strong>
          <p id="sales-total-note">Loading sales…</p>
        </article>
        <article class="dashboard-stat dashboard-stat--red">
          <div class="dashboard-stat__label"><span class="dashboard-stat__icon"><i data-icon="list"></i></span><span>Sales This Month</span><i class="dashboard-stat__dot"></i></div>
          <strong id="sales-month" class="dashboard-stat__value">—</strong>
          <p id="sales-month-note">From ordered quotations</p>
        </article>
        <article class="dashboard-stat dashboard-stat--red">
          <div class="dashboard-stat__label"><span class="dashboard-stat__icon"><i data-icon="list"></i></span><span>Ordered Quotations</span><i class="dashboard-stat__dot"></i></div>
          <strong id="sales-orders" class="dashboard-stat__value">—</strong>
          <p id="sales-orders-note">Loading quotations…</p>
        </article>
        <article class="dashboard-stat dashboard-stat--blue">
          <div class="dashboard-stat__label"><span class="dashboard-stat__icon"><i data-icon="box"></i></span><span>Delivered Quotations</span><i class="dashboard-stat__dot"></i></div>
          <strong id="sales-delivered" class="dashboard-stat__value">—</strong>
          <p id="sales-delivered-note">Quotations marked Delivered</p>
        </article>
        <article class="dashboard-stat dashboard-stat--yellow">
          <div class="dashboard-stat__label"><span class="dashboard-stat__icon"><i data-icon="clock"></i></span><span>Awaiting Delivery</span><i class="dashboard-stat__dot"></i></div>
          <strong id="sales-awaiting" class="dashboard-stat__value">—</strong>
          <p id="sales-awaiting-note">Approved or sent, not yet delivered</p>
        </article>
      </section>

      <div class="dashboard__sections">
        <div class="dashboard__stack">
          <section class="dashboard-panel dashboard-sales" aria-labelledby="dashboard-sales-title">
            <div class="dashboard-panel__head">
              <div><h2 id="dashboard-sales-title">Best Sellers</h2><p>Top 5 items from ordered quotations</p></div>
              <a href="inventory.php#sales-report">Sales report</a>
            </div>
            <div class="dashboard-table-wrap">
              <table class="dashboard-table">
                <thead><tr><th scope="col">Item</th><th scope="col">Units sold</th><th scope="col" class="dashboard-table__amount">Sales</th></tr></thead>
                <tbody id="dashboard-sales-items"><tr><td class="dashboard-empty" colspan="3">Loading sales…</td></tr></tbody>
              </table>
            </div>
          </section>

          <section class="dashboard-panel" aria-labelledby="dashboard-logs-title">
          <div class="dashboard-panel__head">
            <div><h2 id="dashboard-logs-title">Recent Activity</h2><p>Employee logins, edits, and other workspace actions</p></div>
            <a href="log.php">View all</a>
          </div>
          <div id="dashboard-logs" class="dashboard-logs" aria-live="polite">
            <p class="dashboard-empty">Loading activity…</p>
          </div>
          </section>
        </div>

        <section class="dashboard-panel" aria-labelledby="dashboard-quotations-title">
          <div class="dashboard-panel__head">
            <div><h2 id="dashboard-quotations-title">Saved Quotations</h2><p>10 most recently saved</p></div>
            <a href="savedquotations.php">View all</a>
          </div>
          <div class="dashboard-table-wrap">
            <table class="dashboard-table">
              <thead><tr><th scope="col">Quotation</th><th scope="col">Client</th><th scope="col">Status</th><th scope="col" class="dashboard-table__amount">Total</th></tr></thead>
              <tbody id="dashboard-quotations"><tr><td class="dashboard-empty" colspan="4">Loading quotations…</td></tr></tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
<?php page_shell_end(); ?>
<?php page_end(); ?>
