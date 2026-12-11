<?php
require __DIR__ . '/includes/layout.php';
page_start(['title' => 'Archive', 'page' => 'archive', 'role' => 'admin', 'crumb' => 'Archive', 'js' => 'archive.js']);
?>
    <main class="content">
      <div class="page-head">
        <div class="page-head__copy">
          <h1>Archive</h1>
          <p class="page-head__description">Restore archived records or permanently remove them from the workspace.</p>
        </div>
        <div class="search">
          <i data-icon="search" data-size="16"></i>
          <input id="search" type="text" maxlength="40" placeholder="Search" aria-label="Search the archive" autocomplete="off">
        </div>
        <div class="select-wrap">
          <select class="input archive-filter" id="type-filter" aria-label="Filter by type">
            <option value="all">All types</option>
            <option value="employee">Employees</option>
            <option value="client">Clients</option>
            <option value="inventory">Inventory items</option>
            <option value="quotation">Quotations</option>
            <option value="preset">Presets</option>
            <option value="category">Categories</option>
          </select>
        </div>
        <p class="count" id="count" aria-live="polite"></p>
        <div class="bulk-bar" id="archive-bulk-bar">
          <span id="archive-selected-count">0 selected</span>
          <button class="button button--ghost button--sm" type="button" id="archive-deselect-all" disabled>Deselect all</button>
          <button class="button button--ghost button--sm" type="button" id="archive-bulk-restore" disabled>Restore selected</button>
          <button class="button button--danger-outline button--sm" type="button" id="archive-bulk-delete" disabled>Delete selected</button>
          <button class="button button--ghost" type="button" id="empty-archive"><i data-icon="trash" data-size="14"></i> Empty archive</button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">Type</th>
              <th scope="col">Item</th>
              <th scope="col">Details</th>
              <th scope="col">Deleted by</th>
              <th scope="col">Date and Time</th>
              <th scope="col" class="col-center">Restore</th>
              <th scope="col" class="col-center">Delete permanently</th>
            </tr>
          </thead>
          <tbody id="archive-rows"></tbody>
        </table>
      </div>
    </main>
<?php page_shell_end(); ?>

  <!-- Delete confirmation -->
  <dialog class="modal" id="delete-dialog" aria-labelledby="delete-title">
    <div class="modal__body">
      <h2 id="delete-title">Delete permanently?</h2>
      <p class="modal__lead" id="delete-text"></p>
    </div>
    <div class="modal__foot">
      <button class="button button--ghost" type="button" data-close>Cancel</button>
      <button class="button" type="button" id="confirm-delete">Delete</button>
    </div>
  </dialog>
<?php page_end(); ?>