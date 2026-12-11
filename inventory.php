<?php
require __DIR__ . '/includes/layout.php';
page_start(['title' => 'Inventory', 'page' => 'inventory', 'access' => 'inventory', 'crumb' => 'Inventory', 'css' => 'inventory.css', 'js' => 'inventory.js,sales.js']);
?>
    <main class="content inv" aria-label="Inventory">
      <div class="inv-head">
        
        <div class="inv-head__text">
          <div class="inv-head__title">
            <h1>Inventory</h1>
          </div>
          <p>Manage stock, suppliers and pricing for your workspace.</p>
        </div>
        <button class="button inv-head__add" type="button" id="add-item"><i data-icon="plus" data-size="14"></i> Add Item</button>
      </div>

      <section class="inv-stats" aria-label="Inventory summary">
        <article class="stat">
          <header class="stat__head">
            <span class="stat__icon stat__icon--blue" data-glyph="stack"></span>
            <span class="stat__label">Inventory Items</span>
            <span class="stat__dot stat__dot--red" aria-hidden="true"></span>
          </header>
          <p class="stat__value" id="stat-items">0</p>
          <p class="stat__note" id="stat-items-note"></p>
        </article>
        <article class="stat">
          <header class="stat__head">
            <span class="stat__icon stat__icon--blue" data-glyph="box"></span>
            <span class="stat__label">Low stock</span>
            <span class="stat__dot stat__dot--yellow" aria-hidden="true"></span>
          </header>
          <p class="stat__value" id="stat-low">0</p>
          <p class="stat__note" id="stat-low-note"></p>
        </article>
        <article class="stat">
          <header class="stat__head">
            <span class="stat__icon stat__icon--red" data-glyph="alert"></span>
            <span class="stat__label">Out of stock</span>
            <span class="stat__dot stat__dot--red" aria-hidden="true"></span>
          </header>
          <p class="stat__value" id="stat-out">0</p>
          <p class="stat__note" id="stat-out-note"></p>
        </article>
        <article class="stat">
          <header class="stat__head">
            <span class="stat__icon stat__icon--blue" data-glyph="peso"></span>
            <span class="stat__label">Stock value</span>
            <span class="stat__dot stat__dot--blue" aria-hidden="true"></span>
          </header>
          <p class="stat__value" id="stat-value">₱0.00</p>
          <p class="stat__note">On-hand quantity × supplier cost</p>
        </article>
      </section>

      <div class="inv-toolbar">
        <div class="inv-search">
          <i data-icon="search" data-size="16"></i>
          <input id="inv-search" type="search" maxlength="100" placeholder="Search item name, brand or identifier..." aria-label="Search inventory" autocomplete="off">
        </div>
        <div class="select">
          <select id="filter-category" aria-label="Filter by category">
            <option value="all">All categories</option>
          </select>
          <i data-icon="chevronDown" data-size="14"></i>
        </div>
        <div class="select">
          <select id="filter-supplier" aria-label="Filter by supplier"></select>
          <i data-icon="chevronDown" data-size="14"></i>
        </div>
        <div class="select">
          <select id="filter-stock" aria-label="Filter by stock status">
            <option value="all">All stock</option>
            <option value="in">In stock</option>
            <option value="low">Low stock</option>
            <option value="out">Out of stock</option>
          </select>
          <i data-icon="chevronDown" data-size="14"></i>
        </div>
        <button class="button button--ghost" type="button" id="manage-categories"><span data-glyph="stack"></span> Edit Categories</button>
        <button class="button button--ghost" type="button" id="manage-suppliers"><i data-icon="box" data-size="14"></i> Edit Suppliers</button>
      </div>

      <div class="bulk-bar inv-selection-bar" id="inv-bulk-bar" role="group" aria-label="Inventory selection actions">
        <span id="inv-selected-count" aria-live="polite">0 selected</span>
        <button class="button button--ghost button--sm" type="button" id="inv-deselect-all" disabled>Deselect all</button>
        <button class="button button--danger-outline button--sm" type="button" id="inv-bulk-delete" disabled>Archive selected</button>
      </div>

      <section class="inv-table" aria-label="Inventory list">
        <div class="inv-table__bar">
          <p id="inv-count" aria-live="polite"></p>
          <p>Prices in Pesos / UOM · Excludes tax</p>
        </div>
        <div class="table-wrap inv-table__scroll">
          <table class="data inv-data">
            <thead>
              <tr>
                <th scope="col" class="col-center select-col"><input id="inv-select-all" type="checkbox" aria-label="Select all filtered inventory items"></th>
                <th scope="col">Item / Product</th>
                <th scope="col">SKU / Item Code</th>
                <th scope="col">Category</th>
                <th scope="col">Supplier</th>
                <th scope="col">Stock</th>
                <th scope="col">Supplier Price</th>
                <th scope="col">Retail Price</th>
                <th scope="col">Wholesale Price</th>
                <th scope="col">Special Price</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody id="inv-rows"></tbody>
          </table>
        </div>
        <footer class="pager">
          <p id="pager-summary" aria-live="polite"></p>
          <div class="pager__controls">
            <label class="pager__size">Rows per page
              <span class="select select--sm">
                <select id="page-size" aria-label="Rows per page">
                  <option value="5">5</option>
                  <option value="10" selected>10</option>
                  <option value="20">20</option>
                  <option value="50">50</option>
                </select>
                <i data-icon="chevronDown" data-size="12"></i>
              </span>
            </label>
            <nav class="pager__pages" id="pager-pages" aria-label="Pagination"></nav>
          </div>
        </footer>
      </section>

      <section class="sales-report" id="sales-report" aria-labelledby="sales-title">
        <div class="sales-report__heading">
          <div>
            <h2 id="sales-title">Sales Report</h2>
            <p>Ordered quotations only; pending, sent, and cancelled quotations are excluded.</p>
          </div>
          <button class="button button--ghost" type="button" id="sales-export-pdf"><i data-icon="download" data-size="14"></i> Download PDF</button>
        </div>

        <form class="sales-filter" id="sales-filter">
          <label>From <input class="input" id="sales-from" type="date"></label>
          <label>To <input class="input" id="sales-to" type="date"></label>
          <button class="button" type="submit">Apply dates</button>
          <button class="button button--ghost" type="button" id="sales-month">This month</button>
          <button class="button button--ghost" type="button" id="sales-all">All time</button>
        </form>

        <div class="sales-summary" aria-live="polite">
          <article class="sales-summary__card">
            <span>Sales</span>
            <strong id="sales-revenue">₱0.00</strong>
            <small id="sales-range-note">All time</small>
          </article>
          <article class="sales-summary__card">
            <span>Ordered quotations</span>
            <strong id="sales-orders">0</strong>
            <small id="sales-units-note">0 units sold</small>
          </article>
          <article class="sales-summary__card">
            <span>This month</span>
            <strong id="sales-month-revenue">₱0.00</strong>
            <small id="sales-month-orders">0 ordered quotations</small>
          </article>
        </div>

        <section class="sales-table" aria-labelledby="sales-items-count">
          <h3 id="sales-items-count">Sales by item</h3>
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>Item</th><th>SKU</th><th>Units sold</th><th class="num">Sales</th></tr></thead>
              <tbody id="sales-items"><tr><td colspan="4" class="sales-empty">Loading sales…</td></tr></tbody>
            </table>
          </div>
        </section>

        <section class="sales-table" aria-labelledby="sales-orders-count">
          <h3 id="sales-orders-count">Ordered quotations</h3>
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>Quotation</th><th>Client</th><th>Date</th><th>Status</th><th class="num">Total</th></tr></thead>
              <tbody id="sales-order-rows"><tr><td colspan="5" class="sales-empty">Loading quotations…</td></tr></tbody>
            </table>
          </div>
        </section>
      </section>
    </main>
<?php page_shell_end(); ?>

  <div class="reorder-menu" id="reorder-menu" role="menu" aria-label="Change position" hidden>
    <button type="button" role="menuitem" data-move="up"><span data-glyph="up"></span> Move Up</button>
    <button type="button" role="menuitem" data-move="down"><span data-glyph="down"></span> Move Down</button>
  </div>

  <dialog class="modal modal--wide modal--item" id="item-dialog" aria-labelledby="item-title">
    <form id="item-form" novalidate>
      <header class="item-head">
        <div>
          <h2 id="item-title">Add Item</h2>
          <p class="modal__lead" id="item-lead">Enter the details of the new inventory item.</p>
        </div>
        <button class="item-head__close" type="button" data-close aria-label="Close"><span data-glyph="close"></span></button>
      </header>

      <div class="item-scroll">
        <section class="item-section" aria-labelledby="sec-basic">
          <h3 id="sec-basic">Basic Information</h3>
          <div class="item-row">
            <div class="field item-row__full">
              <label for="f-name">Item Name <span class="req">*</span></label>
              <input class="input" id="f-name" type="text" autocomplete="off" maxlength="80" placeholder="e.g. A4 Bondpaper 70gsm">
              <p class="field__error" hidden></p>
            </div>
            <div class="field">
              <label for="f-sku">SKU / Item Code</label>
              <input class="input" id="f-sku" type="text" autocomplete="off" maxlength="30" readonly tabindex="-1" placeholder="Assigned automatically">
              <p class="field__error" hidden></p>
            </div>
            <div class="field">
              <label for="f-category">Category <span class="req">*</span></label>
              <div class="select select--field">
                <select class="input" id="f-category" aria-label="Category">
                  <option value="">Select category</option>
                </select>
                <i data-icon="chevronDown" data-size="14"></i>
              </div>
              <p class="field__error" hidden></p>
            </div>
            <div class="field">
              <label for="f-uom">Unit <span class="req">*</span></label>
              <div class="select select--field">
                <select class="input" id="f-uom"></select>
                <i data-icon="chevronDown" data-size="14"></i>
              </div>
              <p class="field__error" hidden></p>
            </div>
            <div class="field">
              <label for="f-brand">Brand / Variant</label>
              <input class="input" id="f-brand" type="text" autocomplete="off" maxlength="60" placeholder="e.g. Pilot">
              <p class="field__error" hidden></p>
            </div>
          </div>
        </section>

        <section class="item-section" aria-labelledby="sec-supplier">
          <h3 id="sec-supplier">Supplier Information</h3>
          <p class="item-section__hint">The supplier price is the base used to calculate selling prices.</p>
          <div class="item-row">
            <div class="field">
              <label for="f-supplier">Supplier <span class="req">*</span></label>
              <div class="select select--field">
                <select class="input" id="f-supplier"></select>
                <i data-icon="chevronDown" data-size="14"></i>
              </div>
              <p class="field__error" hidden></p>
            </div>
            <div class="field">
              <label for="f-supplier-price">Supplier Price <span class="req">*</span></label>
              <div class="prefix">
                <span aria-hidden="true">₱</span>
                <input class="input" id="f-supplier-price" type="number" min="0" step="0.01" inputmode="decimal" required placeholder="0.00">
              </div>
              <p class="field__error" hidden></p>
            </div>

            <div class="item-photo item-row__full">
              <div class="item-photo__frame"><img id="item-image-preview" alt="Product preview"></div>
              <div class="item-photo__side">
                <span class="item-photo__label">Product image</span>
                <p class="item-photo__hint" id="item-image-hint">The image follows the item name. Upload your own to override it.</p>
                <input id="item-image" type="file" accept="image/*" hidden>
                <div class="item-photo__actions">
                  <button class="button button--ghost button--sm" type="button" id="item-image-pick">Upload image</button>
                  <button class="button button--ghost button--sm" type="button" id="item-image-clear">Use automatic</button>
                </div>
                <p class="field__error" id="item-image-error" hidden></p>
              </div>
            </div>

            <div class="field item-row__full">
              <label for="f-supplier-link">Supplier Product Link (optional)</label>
              <input class="input" id="f-supplier-link" type="url" maxlength="500" placeholder="https://..." autocomplete="url">
              <p class="field__error" hidden></p>
            </div>
          </div>
        </section>

        <section class="item-section" aria-labelledby="sec-pricing">
          <h3 id="sec-pricing">Pricing Information</h3>
          <p class="item-section__hint">Selling prices are calculated from markup percentages, and can also be entered manually.</p>
          <div class="item-info" role="note">
            <span data-glyph="info"></span>
            <p>Selling Price = Supplier Price × (1 + Markup %). Changing a markup recalculates its price; entering a price manually overrides that calculation.</p>
          </div>
          <div class="price-cards">
            <div class="price-card">
              <h4>Retail Price</h4>
              <div class="field">
                <label for="f-retail-markup">Markup %</label>
                <div class="suffix">
                  <input class="input" id="f-retail-markup" type="number" min="0" max="10000" step="1" inputmode="decimal" value="10">
                  <span aria-hidden="true">%</span>
                </div>
                <p class="field__error" hidden></p>
              </div>
              <div class="price-card__result">
                <label for="f-retail-price">Retail price</label>
                <input class="price-card__value" id="f-retail-price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00">
                <p class="field__error" hidden></p>
              </div>
            </div>
            <div class="price-card">
              <h4>Wholesale Price</h4>
              <div class="field">
                <label for="f-wholesale-markup">Markup %</label>
                <div class="suffix">
                  <input class="input" id="f-wholesale-markup" type="number" min="0" max="10000" step="1" inputmode="decimal" value="5">
                  <span aria-hidden="true">%</span>
                </div>
                <p class="field__error" hidden></p>
              </div>
              <div class="price-card__result">
                <label for="f-wholesale-price">Wholesale price</label>
                <input class="price-card__value" id="f-wholesale-price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00">
                <p class="field__error" hidden></p>
              </div>
            </div>
            <div class="price-card">
              <h4>Special Price</h4>
              <div class="field">
                <label for="f-special-markup">Markup %</label>
                <div class="suffix">
                  <input class="input" id="f-special-markup" type="number" min="0" max="10000" step="1" inputmode="decimal" value="2">
                  <span aria-hidden="true">%</span>
                </div>
                <p class="field__error" hidden></p>
              </div>
              <div class="price-card__result">
                <label for="f-special-price">Special price</label>
                <input class="price-card__value" id="f-special-price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00">
                <p class="field__error" hidden></p>
              </div>
            </div>
          </div>
        </section>

        <section class="item-section" aria-labelledby="sec-stock">
          <h3 id="sec-stock">Stock Information</h3>
          <div class="item-row">
            <div class="field">
              <label for="f-stock">Stock on Hand <span class="req">*</span></label>
              <input class="input" id="f-stock" type="number" min="0" step="1" inputmode="numeric" placeholder="0">
              <p class="item-section__hint item-section__hint--field">Current quantity in the unit chosen above.</p>
              <p class="field__error" hidden></p>
            </div>
            <div class="field">
              <label for="f-threshold">Low Stock Alert Threshold <span class="req">*</span></label>
              <input class="input" id="f-threshold" type="number" min="0" step="1" inputmode="numeric" value="8" required>
              <p class="item-section__hint item-section__hint--field">Flagged as low stock at or below this number.</p>
              <p class="field__error" hidden></p>
            </div>
            <div class="field item-row__full">
              <label for="f-notes">Notes (optional)</label>
              <textarea class="input item-notes" id="f-notes" rows="3" maxlength="500" placeholder="Add notes about this item…"></textarea>
              <p class="field__error" hidden></p>
            </div>
          </div>
        </section>

        <p class="message message--error" id="item-message" role="alert" hidden></p>
      </div>

      <footer class="item-foot">
        <span class="item-foot__req"><span class="req">*</span> Required fields</span>
        <div class="item-foot__actions">
          <button class="button button--ghost" type="button" data-close>Cancel</button>
          <button class="button" type="submit" id="item-save">Save Item</button>
        </div>
      </footer>
    </form>
  </dialog>

  <dialog class="modal modal--wide" id="view-dialog" aria-labelledby="view-title">
    <div class="modal__body">
      <div class="view-head">
        <div class="view-head__image"><img id="view-image" alt=""></div>
        <div class="view-head__text">
          <h2 id="view-title"></h2>
          <p id="view-brand"></p>
          <span class="status" id="view-status"></span>
        </div>
      </div>
      <dl class="details details--view" id="view-details"></dl>
    </div>
    <div class="modal__foot">
      <button class="button button--ghost" type="button" data-close>Close</button>
    </div>
  </dialog>

  <dialog class="modal" id="supplier-dialog" aria-labelledby="supplier-title">
    <form id="supplier-form" novalidate>
      <div class="modal__body">
        <h2 id="supplier-title">Add new supplier</h2>
        <div class="field">
          <label for="supplier-name">Supplier name</label>
          <input class="input" id="supplier-name" type="text" autocomplete="off" maxlength="60">
          <p class="field__error" hidden></p>
        </div>
      </div>
      <div class="modal__foot">
        <button class="button button--ghost" type="button" id="supplier-cancel">Cancel</button>
        <button class="button" type="submit" id="supplier-save">Save Supplier</button>
      </div>
    </form>
  </dialog>

  <dialog class="modal" id="suppliers-dialog" aria-labelledby="suppliers-title">
    <div class="modal__body">
      <h2 id="suppliers-title">Suppliers</h2>
      <p class="modal__lead">Deleting a supplier moves it to the Archive. A supplier that still has items can't be deleted.</p>
      <ul class="supplier-list" id="supplier-list"></ul>
    </div>
    <div class="modal__foot">
      <button class="button button--ghost" type="button" data-close>Close</button>
      <button class="button" type="button" id="supplier-new"><i data-icon="plus" data-size="14"></i> Add supplier</button>
    </div>
  </dialog>

  <dialog class="modal" id="categories-dialog" aria-labelledby="categories-title">
    <div class="modal__body">
      <h2 id="categories-title">Categories</h2>
      <p class="modal__lead">Deleting a category moves it to the Archive. A category that still has items can't be deleted.</p>
      <ul class="supplier-list" id="category-list"></ul>
    </div>
    <div class="modal__foot">
      <button class="button button--ghost" type="button" data-close>Close</button>
      <button class="button" type="button" id="category-new"><i data-icon="plus" data-size="14"></i> Add category</button>
    </div>
  </dialog>

  <dialog class="modal" id="category-dialog" aria-labelledby="category-title">
    <form id="category-form" novalidate>
      <div class="modal__body">
        <h2 id="category-title">Add new category</h2>
        <div class="field">
          <label for="category-name">Category name</label>
          <input class="input" id="category-name" type="text" autocomplete="off" maxlength="80" placeholder="e.g. Specialty Paper">
          <p class="field__error" hidden></p>
        </div>
      </div>
      <div class="modal__foot">
        <button class="button button--ghost" type="button" id="category-cancel">Cancel</button>
        <button class="button" type="submit" id="category-save">Save Category</button>
      </div>
    </form>
  </dialog>

  <dialog class="modal" id="delete-dialog" aria-labelledby="delete-title">
    <div class="modal__body">
      <h2 id="delete-title">Delete item?</h2>
      <p class="modal__lead" id="delete-text"></p>
    </div>
    <div class="modal__foot">
      <button class="button button--ghost" type="button" data-close>Cancel</button>
      <button class="button" type="button" id="confirm-delete">Delete</button>
    </div>
  </dialog>
<?php page_end(); ?>