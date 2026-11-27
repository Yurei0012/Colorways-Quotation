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

      <section class="dashboard-panel dashboard-sales" aria-labelledby="dashboard-sales-title">
        <div class="dashboard-panel__head">
          <div><h2 id="dashboard-sales-title">Sales this month</h2><p>Quotations marked Ordered</p></div>
          <a href="inventory.php#sales-report">Open sales report</a>
        </div>
        <div class="dashboard-sales__metrics">
          <div><span>Revenue</span><strong id="dashboard-sales-revenue">₱0.00</strong></div>
          <div><span>Ordered quotations</span><strong id="dashboard-sales-orders">0</strong></div>
          <div><span>Units sold</span><strong id="dashboard-sales-units">0</strong></div>
        </div>
      </section>

      <section class="dashboard-panel" aria-labelledby="dashboard-top-sellers-title">
        <div class="dashboard-panel__head">
          <div><h2 id="dashboard-top-sellers-title">Top Sellers</h2><p>Top five items by sales revenue</p></div>
        </div>
        <div class="dashboard-table-wrap">
          <table class="dashboard-table">
            <thead><tr><th scope="col">Item Name</th><th scope="col">SKU</th><th scope="col">Units Sold</th><th scope="col" class="dashboard-table__amount">Revenue</th></tr></thead>
            <tbody id="dashboard-top-sellers"><tr><td class="dashboard-empty" colspan="4">Loading sales…</td></tr></tbody>
          </table>
        </div>
      </section>

      <div class="dashboard__sections">
        <section class="dashboard-panel" aria-labelledby="dashboard-logs-title">
          <div class="dashboard-panel__head">
            <div><h2 id="dashboard-logs-title">Recent Activity</h2><p>Employee logins, edits, and other workspace actions</p></div>
            <a href="log.php">View all</a>
          </div>
          <div id="dashboard-logs" class="dashboard-logs" aria-live="polite">
            <p class="dashboard-empty">Loading activity…</p>
          </div>
        </section>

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
