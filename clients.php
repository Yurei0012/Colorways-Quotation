<?php
require __DIR__ . '/includes/layout.php';
page_start(['title' => 'Clients', 'page' => 'clients', 'access' => 'clients', 'crumb' => 'Client', 'js' => 'clients.js']);
?>
    <main class="content">
      <div class="page-head">
        <div class="page-title">
          <div class="page-title__row">
            <h1>Clients</h1>
          </div>
          <p>Add, edit or delete the companies and contact people you quote. Pick one on the Quotation page to auto-fill their details.</p>
        </div>
        <label class="search" for="search">
          <span data-icon="search" data-size="16"></span>
          <input id="search" type="search" maxlength="100" placeholder="Search" autocomplete="off" aria-label="Search clients">
        </label>
        <span class="count" id="count" aria-live="polite"></span>
        <div class="bulk-bar" id="client-bulk-bar" hidden>
          <span id="client-selected-count">0 selected</span>
          <button class="button button--ghost button--sm" type="button" id="client-deselect-all">Deselect all</button>
          <button class="button button--danger-outline button--sm" type="button" id="client-bulk-delete">Archive selected</button>
        </div>
      </div>

      <div class="clients-layout">
        <div class="client-table-panel">
          <div class="table-wrap">
            <table class="data">
              <thead>
                <tr>
                  <th scope="col" class="col-center select-col"><input id="client-select-all" type="checkbox" aria-label="Select all filtered clients"></th>
                  <th scope="col">Company ID</th>
                  <th scope="col">Company Name</th>
                  <th scope="col">TIN Number</th>
                  <th scope="col">Address</th>
                  <th scope="col">Mobile No.</th>
                  <th scope="col">Landline No.</th>
                  <th scope="col">Contact Person</th>
                  <th scope="col">Designation</th>
                  <th scope="col">Company Industry</th>
                  <th scope="col">Payment Terms</th>
                  <th scope="col">Quotation Count</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody id="client-rows"></tbody>
            </table>
          </div>
          <nav class="saved-pagination client-pagination" id="client-pagination" aria-label="Client pages"></nav>
        </div>

        <aside class="client-form-panel" aria-labelledby="edit-title">
          <form id="edit-form" novalidate>
            <div class="client-form__body">
              <h2 id="edit-title">Add client</h2>
              <p class="client-form__lead" id="edit-lead">The Company ID is assigned automatically. People at the same company share one Company ID.</p>

              <div class="client-grid">
                <div class="field">
                  <label for="c-code">Company ID</label>
                  <input class="input" id="c-code" type="text" maxlength="20" readonly tabindex="-1" placeholder="Assigned automatically">
                </div>
                <div class="field">
                  <label for="c-company">Company Name <span class="req">*</span></label>
                  <input class="input" id="c-company" type="text" autocomplete="off" maxlength="100">
                  <p class="field__error" hidden></p>
                </div>
                <div class="field">
                  <label for="c-tin">TIN Number</label>
                  <input class="input" id="c-tin" type="text" autocomplete="off" maxlength="15" placeholder="123-456-789-000">
                  <p class="field__error" hidden></p>
                </div>
                <div class="field">
                  <label for="c-industry">Company Industry</label>
                  <input class="input" id="c-industry" type="text" autocomplete="off" maxlength="100" placeholder="e.g. Food and Beverage">
                  <p class="field__error" hidden></p>
                </div>
                <div class="field field--wide">
                  <label for="c-address">Address <span class="req">*</span></label>
                  <textarea class="input input--area" id="c-address" rows="2" maxlength="500"></textarea>
                  <p class="field__error" hidden></p>
                </div>
                <div class="field">
                  <label for="c-mobile">Mobile No.</label>
                  <input class="input" id="c-mobile" type="tel" inputmode="tel" maxlength="13" autocomplete="off" placeholder="0912-345-6789">
                  <p class="field__error" hidden></p>
                </div>
                <div class="field">
                  <label for="c-landline">Landline No.</label>
                  <input class="input" id="c-landline" type="tel" inputmode="tel" maxlength="13" autocomplete="off" placeholder="046-487-3741">
                  <p class="field__error" hidden></p>
                </div>
                <div class="field">
                  <label for="c-name">Contact Person <span class="req">*</span></label>
                  <input class="input" id="c-name" type="text" autocomplete="off" maxlength="100">
                  <p class="field__error" hidden></p>
                </div>
                <div class="field">
                  <label for="c-designation">Designation</label>
                  <input class="input" id="c-designation" type="text" autocomplete="off" maxlength="100">
                  <p class="field__error" hidden></p>
                </div>
                <div class="field">
                  <label for="c-terms">Payment Terms</label>
                  <input class="input" id="c-terms" type="text" autocomplete="off" maxlength="100" placeholder="e.g. Cash on Delivery (COD)">
                  <p class="field__error" hidden></p>
                </div>
                <div class="field">
                  <label for="c-count">Quotation Count</label>
                  <input class="input" id="c-count" type="text" maxlength="10" readonly tabindex="-1" value="0">
                </div>
              </div>
            </div>
            <div class="client-form__foot">
              <button class="button button--ghost" type="button" id="cancel-edit" hidden>Cancel edit</button>
              <button class="button" type="submit" id="edit-save"><i data-icon="plus" data-size="14"></i> Add client</button>
            </div>
          </form>
        </aside>
      </div>
    </main>
<?php page_shell_end(); ?>

  <dialog class="modal client-view-dialog" id="client-view-dialog" aria-labelledby="client-view-title">
    <div class="modal__body">
      <h2 id="client-view-title"></h2>
      <p class="modal__lead" id="client-view-code"></p>
      <dl class="details client-view-details" id="client-view-details"></dl>
    </div>
    <div class="modal__foot">
      <button class="button button--ghost" type="button" data-close>Close</button>
    </div>
  </dialog>

  <!-- Delete client -->
  <dialog class="modal" id="delete-dialog" aria-labelledby="delete-title">
    <div class="modal__body">
      <h2 id="delete-title">Delete this client?</h2>
      <p class="modal__lead" id="delete-text"></p>
    </div>
    <div class="modal__foot">
      <button class="button button--ghost" type="button" data-close>Cancel</button>
      <button class="button" type="button" id="confirm-delete">Delete</button>
    </div>
  </dialog>
<?php page_end(); ?>