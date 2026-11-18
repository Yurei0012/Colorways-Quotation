<?php
require __DIR__ . '/includes/layout.php';
page_start(['title' => 'Archive', 'page' => 'archive', 'role' => 'admin', 'crumb' => 'Archive', 'js' => 'archive.js']);
?>
    <main class="content">
      <div class="page-head">
        <h1>Archive</h1>
        <div class="search">
          <i data-icon="search" data-size="16"></i>
          <input id="search" type="text" placeholder="Search" aria-label="Search the archive" autocomplete="off">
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
        <div class="page-actions">
          <button class="button button--ghost" type="button" id="empty-archive"><i data-icon="trash" data-size="14"></i> Empty archive</button>
        </div>
      </div>

      <div class="notice">
        <div class="notice__main">
          <i data-icon="shield" data-size="16"></i>
          <div>
            <strong>Deleted items wait here</strong>
            <p>Anything deleted in the workspace is kept in the archive. Restore it, or delete it permanently (this cannot be undone).</p>
          </div>
        </div>
        <span class="notice__side"><i data-icon="lock" data-size="13"></i> Restricted section</span>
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