<?php
require __DIR__ . '/includes/layout.php';
page_start(['title' => 'Log', 'page' => 'log', 'role' => 'admin', 'crumb' => 'Employees', 'js' => 'log.js']);
?>
    <main class="content">
      <div class="page-head">
        <h1>Welcome Admin</h1>
        <div class="search">
          <i data-icon="search" data-size="16"></i>
          <input id="search" type="text" placeholder="Search" aria-label="Search the activity log" autocomplete="off">
        </div>
        <p class="count" id="count" aria-live="polite"></p>
        <div class="page-actions">
          <a class="button" href="employees.php"><i data-icon="users" data-size="14"></i> Employees List</a>
        </div>
      </div>

      <div class="log-filters" role="group" aria-label="Sort and filter the activity log">
        <label class="log-filter"><span>Show</span>
          <select class="input" id="filter-category" aria-label="Filter by activity type"><option value="all">All activity</option></select>
        </label>
        <label class="log-filter"><span>Who</span>
          <select class="input" id="filter-employee" aria-label="Filter by person"><option value="all">Everyone</option></select>
        </label>
        <label class="log-filter"><span>Module</span>
          <select class="input" id="filter-module" aria-label="Filter by module"><option value="all">All modules</option></select>
        </label>
        <label class="log-filter"><span>From</span><input class="input" id="filter-from" type="date" aria-label="From date"></label>
        <label class="log-filter"><span>To</span><input class="input" id="filter-to" type="date" aria-label="To date"></label>
        <label class="log-filter"><span>Sort</span>
          <select class="input" id="filter-sort" aria-label="Sort order">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="person">Person A–Z</option>
            <option value="activity">Activity A–Z</option>
          </select>
        </label>
        <button class="button button--ghost" type="button" id="filter-reset">Reset</button>
        <button class="button button--ghost" type="button" id="export-all"><i data-icon="download" data-size="14"></i> Export list</button>
      </div>

      <div class="notice">
        <div class="notice__main">
          <i data-icon="shield" data-size="16"></i>
          <div>
            <strong>Administrator access</strong>
            <p>Editing, adding and deleting inventory items requires admin authorization. Non-administrators cannot access this section.</p>
          </div>
        </div>
        <span class="notice__side"><i data-icon="lock" data-size="13"></i> Restricted section</span>
      </div>

      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">Employee Name</th>
              <th scope="col">Date and Time</th>
              <th scope="col">Activity</th>
              <th scope="col">Type</th>
              <th scope="col">Module</th>
              <th scope="col" class="col-center">Actions</th>
              <th scope="col" class="col-center">Export</th>
            </tr>
          </thead>
          <tbody id="log-rows"></tbody>
        </table>
      </div>
    </main>
<?php page_shell_end(); ?>

  <!-- Entry details -->
  <dialog class="modal" id="details-dialog" aria-labelledby="details-title">
    <div class="modal__body">
      <h2 id="details-title">Log entry</h2>
      <dl class="details">
        <dt>Employee</dt><dd id="d-employee"></dd>
        <dt>Type</dt><dd id="d-category"></dd>
        <dt>Date and time</dt><dd id="d-time"></dd>
        <dt>Activity</dt><dd id="d-activity"></dd>
        <dt>Module</dt><dd id="d-module"></dd>
        <dt>Details</dt><dd id="d-detail" class="pre"></dd>
      </dl>
    </div>
    <div class="modal__foot">
      <button class="button button--ghost" type="button" data-close>Close</button>
      <button class="button" type="button" id="d-export">Export entry</button>
    </div>
  </dialog>
<?php page_end(); ?>