<?php
require __DIR__ . '/includes/layout.php';
page_start(['title' => 'Quotation', 'page' => 'quotation', 'access' => 'quotation', 'crumb' => 'Quotation', 'css' => 'quotation.css', 'js' => 'quotation.js']);
?>
    <main class="content quotation-page" aria-label="Quotation">
      <header class="quote-heading">
        <div>
          <p class="quote-eyebrow">SALES WORKSPACE</p>
          <h1>Create a quotation</h1>
          <p class="quote-heading__copy">Choose products, confirm your client, then preview or save a professional quote.</p>
        </div>
        <a class="button button--ghost" href="savedquotations.php">
          <i data-icon="cloud" data-size="16"></i> Saved quotations
        </a>
      </header>

      <section class="quote-toolbar" aria-label="Product search and filters">
        <label class="quote-search">
          <i data-icon="search" data-size="18"></i>
          <span class="sr-only">Search products</span>
          <input id="product-search" type="search" maxlength="100" placeholder="Search products by name, SKU or brand" autocomplete="off">
        </label>
        <label class="quote-filter"><span>Unit</span><select id="uom-filter" aria-label="Filter by unit"><option value="all">All units</option></select></label>
        <label class="quote-filter"><span>Brand</span><select id="brand-filter" aria-label="Filter by brand"><option value="all">All brands</option></select></label>
        <span class="quote-result-count" id="product-count" aria-live="polite"></span>
      </section>

      <div class="quote-layout">
        <section class="catalog-panel" aria-labelledby="catalog-heading">
          <header class="panel-heading">
            <div><h2 id="catalog-heading">Product catalogue</h2><p>Select products to add them to this quotation.</p></div>
            <span class="catalog-selection" id="selection-count">0 selected</span>
          </header>
          <div class="product-grid" id="product-grid" aria-live="polite"></div>
          <nav class="saved-pagination catalog-pagination" id="product-pagination" aria-label="Product catalogue pages"></nav>
          <footer class="catalog-footer">
            <p>Prices shown are from your current inventory.</p>
            <button class="button" id="add-selected" type="button" disabled><i data-icon="plus" data-size="15"></i> Add selected</button>
          </footer>
        </section>

        <aside class="quote-panel" aria-labelledby="quote-panel-heading">
          <header class="quote-panel__head">
            <button class="button button--ghost quote-back" id="enlarge-back" type="button"><i data-icon="back" data-size="15"></i> Back</button>
            <div><p class="quote-eyebrow">CURRENT TRANSACTION</p><h2 id="quote-panel-heading">Quotation details</h2></div>
            <button class="icon-button" id="reset-quote" type="button" aria-label="Start a new quotation" title="Start a new quotation"><i data-icon="undo" data-size="17"></i></button>
          </header>

          <label class="client-select-label" for="client-select">Prepared for</label>
          <div class="client-select-row">
            <select id="client-select" aria-label="Select client"></select>
            <button class="icon-button" id="edit-client" type="button" aria-label="Edit selected client" title="Edit selected client"><i data-icon="pencil" data-size="15"></i></button>
          </div>
          <div class="client-mini" id="client-summary"></div>

          <div class="quote-options">
            <label class="wholesale-toggle"><input id="wholesale-toggle" type="checkbox"><span class="toggle-track" aria-hidden="true"></span><span><strong>Wholesale pricing</strong><small>Use inventory wholesale prices</small></span></label>
            <button class="text-action" id="new-client" type="button"><i data-icon="plus" data-size="14"></i> New client</button>
          </div>

          <div class="quote-items-heading">
            <div><h3>Items</h3><span id="cart-count">0 items</span></div>
            <div class="quote-items-actions"><button class="text-action" id="enlarge-quote" type="button" aria-pressed="false"><i data-icon="expand" data-size="14"></i> <span>Enlarge</span></button>
            <button class="text-action text-action--danger" id="delete-selected-items" type="button" disabled><i data-icon="trash" data-size="14"></i> Remove</button></div>
          </div>
          <div class="quote-table-wrap">
            <table class="quote-table">
              <thead><tr><th class="quote-check"><span class="sr-only">Select</span></th><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead>
              <tbody id="quote-items">
                <tr><td colspan="5" class="cart-empty"><span class="empty-cart-icon"><i data-icon="list" data-size="21"></i></span><strong>Your quotation is empty</strong><span>Add items from the catalogue to get started.</span></td></tr>
              </tbody>
            </table>
          </div>

          <div class="quote-total-block">
            <div class="quote-subtotal"><span>Subtotal</span><strong id="quote-subtotal">₱0.00</strong></div>
            <div class="quote-total"><span>Total quoted price</span><strong id="quote-total">₱0.00</strong></div>
            <p>Prices are in Philippine pesos.</p>
          </div>

          <div class="quote-panel__actions">
            <button class="button button--ghost" id="manage-presets" type="button"><i data-icon="list" data-size="15"></i> Presets</button>
            <button class="button button--ghost" id="preview-quote" type="button" disabled>Preview quotation</button>
            <button class="button" id="save-quote" type="button" disabled><i data-icon="check" data-size="15"></i> Save quotation</button>
          </div>
            <p class="quote-stock-warning" id="stock-warning" role="status" hidden></p>
          <p class="quote-save-note" id="save-note" aria-live="polite"></p>
        </aside>
      </div>
    </main>
<?php page_shell_end(); ?>

  <dialog class="quote-dialog" id="client-dialog" aria-labelledby="client-dialog-title">
    <form id="client-form">
      <header class="quote-dialog__head"><div><p class="quote-eyebrow">CLIENT INFORMATION</p><h2 id="client-dialog-title">New client</h2></div><button class="icon-button" type="button" data-dialog-close aria-label="Close client dialog"><i data-icon="x" data-size="16"></i></button></header>
      <div class="client-form-grid">
        <label class="quote-field"><span>Company ID</span><input name="companyCode" maxlength="20" readonly tabindex="-1" placeholder="Assigned automatically"></label>
        <label class="quote-field"><span>Company Name <b>*</b></span><input name="company" required maxlength="100"></label>
        <label class="quote-field"><span>TIN Number</span><input name="tinNumber" maxlength="15" placeholder="123-456-789-000"></label>
        <label class="quote-field"><span>Company Industry</span><input name="industry" maxlength="100" placeholder="e.g. Food and Beverage"></label>
        <label class="quote-field quote-field--wide"><span>Address <b>*</b></span><input name="address" required maxlength="500"></label>
        <label class="quote-field"><span>Mobile No.</span><input name="mobile" type="tel" inputmode="tel" maxlength="13" placeholder="0912-345-6789"></label>
        <label class="quote-field"><span>Landline No.</span><input name="landline" type="tel" inputmode="tel" maxlength="13" placeholder="046-487-3741"></label>
        <label class="quote-field"><span>Contact Person <b>*</b></span><input name="name" required maxlength="100"></label>
        <label class="quote-field"><span>Designation</span><input name="designation" maxlength="100"></label>
        <label class="quote-field"><span>Payment Terms</span><input name="paymentTerms" maxlength="100" placeholder="e.g. Cash on Delivery"></label>
        <label class="quote-field"><span>Quotation Count</span><input name="quotationCount" maxlength="10" readonly tabindex="-1" value="0"></label>
      </div>
      <footer class="quote-dialog__actions"><button class="button button--ghost" type="button" data-dialog-close>Cancel</button><button class="button button--ghost" type="button" id="client-reset">Reset</button><button class="button" type="submit" id="client-submit">Add client</button></footer>
    </form>
  </dialog>

  <dialog class="quote-dialog quote-dialog--wide" id="preset-dialog" aria-labelledby="preset-dialog-title">
    <header class="quote-dialog__head">
      <div><p class="quote-eyebrow">QUICK START</p><h2 id="preset-dialog-title">Quotation presets</h2><p>Save common item selections or manage sales offers.</p></div>
      <div class="preset-dialog__head-actions">
        <button class="button button--ghost" id="sales-button" type="button">Sales</button>
        <button class="icon-button" type="button" data-dialog-close aria-label="Close presets dialog"><i data-icon="x" data-size="16"></i></button>
      </div>
    </header>
    <form id="preset-form" class="preset-create-form"><label class="quote-field"><span>Preset name</span><input id="preset-name" required maxlength="80" placeholder="e.g. Monthly office supplies"></label><button class="button" type="submit">Save current items</button></form>
    <div class="preset-list" id="preset-list"></div>
    <section class="preset-editor" id="preset-editor" hidden></section>
  </dialog>

  <dialog class="quote-dialog quote-dialog--sales" id="sales-dialog" aria-labelledby="sales-dialog-title">
    <header class="quote-dialog__head">
      <div><p class="quote-eyebrow">SALES WORKSPACE</p><h2 id="sales-dialog-title">Bundles and promotions</h2><p>Select an offer, or create a new one as an administrator.</p></div>
      <button class="icon-button" type="button" data-dialog-close aria-label="Close promotions dialog"><i data-icon="x" data-size="16"></i></button>
    </header>
    <div class="sales-dialog__layout">
      <section class="sales-list" aria-labelledby="sales-list-title">
        <div class="sales-list__heading">
          <div><h3 id="sales-list-title">Available offers</h3><p>Choose one or more offers for the current quotation.</p></div>
          <button class="button button--ghost" type="button" id="sales-create" hidden>Create promotion</button>
        </div>
        <div id="sales-promotion-list"></div>
        <div class="sales-list__footer">
          <button class="button" type="button" id="sales-apply">Apply selected</button>
        </div>
        <p class="sales-preview" id="sales-preview" aria-live="polite"></p>
      </section>
      <form class="sales-form" id="sales-form" hidden novalidate>
        <h3 id="sales-form-title">Create promotion</h3>
        <label class="quote-field"><span>Name</span><input id="sales-name" maxlength="100" required></label>
        <label class="quote-field"><span>Type</span><span class="quote-select"><select id="sales-kind"><option value="discount">Discount</option><option value="bundle">Bundle</option></select><i data-icon="chevronDown" data-size="14"></i></span></label>
        <label class="quote-field"><span>Discount type</span><span class="quote-select"><select id="sales-discount-type"><option value="percentage">Percentage</option><option value="fixed">Fixed peso amount</option></select><i data-icon="chevronDown" data-size="14"></i></span></label>
        <label class="quote-field"><span>Discount value</span><input id="sales-discount-value" type="number" min="0" max="80" step="0.01" required></label>
        <label class="quote-field"><span>Trigger</span><span class="quote-select"><select id="sales-trigger"><option value="manual">Manual</option><option value="item">Selected item</option><option value="category">Category</option><option value="minimum">Minimum quotation total</option><option value="date">Date period</option></select><i data-icon="chevronDown" data-size="14"></i></span></label>
        <label class="quote-field" id="sales-trigger-value-field" hidden><span>Trigger value</span><input id="sales-trigger-value" maxlength="100"></label>
        <div class="sales-date-row"><label class="quote-field"><span>Start date</span><input id="sales-start" type="date"></label><label class="quote-field"><span>End date</span><input id="sales-end" type="date"></label></div>
        <label class="quote-field" id="sales-bundle-field" hidden><span>Bundle items</span><textarea id="sales-bundle-items" rows="4" maxlength="1000" placeholder="Item ID:quantity, one per line"></textarea></label>
        <label class="quote-check"><input id="sales-stackable" type="checkbox"> Allow stacking with other promotions</label>
        <label class="quote-check"><input id="sales-template" type="checkbox"> Save as reusable template</label>
        <label class="quote-check"><input id="sales-active" type="checkbox" checked> Active</label>
        <div class="sales-form__actions"><button class="button button--ghost" type="button" id="sales-cancel">Cancel</button><button class="button" type="submit" id="sales-save">Save promotion</button></div>
      </form>
    </div>
  </dialog>

  <dialog class="quote-dialog quote-dialog--preview" id="preview-dialog" aria-labelledby="preview-dialog-title">
    <header class="preview-toolbar"><div><p class="quote-eyebrow">DOCUMENT PREVIEW</p><h2 id="preview-dialog-title">Quotation preview</h2></div><div><button class="button button--ghost" type="button" data-dialog-close>Cancel</button><button class="button button--ghost" id="download-quote" type="button"><i data-icon="download" data-size="14"></i> Download</button><button class="button button--icon" id="print-quote" type="button" aria-label="Print quotation"><i data-icon="printer" data-size="16"></i></button></div></header>
    <article class="quotation-document" id="quotation-document"></article>
  </dialog>
<?php page_end(); ?>