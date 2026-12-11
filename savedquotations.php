<?php
require __DIR__ . '/includes/layout.php';
page_start(['title' => 'Saved Quotations', 'page' => 'saved', 'access' => 'saved', 'crumb' => 'Saved Quotations', 'css' => 'quotation.css', 'js' => 'savedquotations.js']);
?>
    <main class="content saved-page" aria-label="Saved Quotations">
      <header class="saved-heading">
        <div>
          <h1>Saved Quotations</h1>
          <p class="page-head__description">Browse past quotations, review their status, and preview a selected document.</p>
        </div>
        <a class="button button--ghost saved-clients" href="clients.php">
          <i data-icon="clients" data-size="15"></i> Edit Clients
        </a>
      </header>

      <div class="saved-toolbar">
        <form class="saved-search" id="saved-search-form" role="search">
          <label class="sr-only" for="saved-search">Search saved quotations</label>
          <i data-icon="search" data-size="22" aria-hidden="true"></i>
          <input id="saved-search" type="search" maxlength="100" placeholder="Search" autocomplete="off">
          <button class="button button--icon" type="submit" aria-label="Search saved quotations"><i data-icon="search" data-size="16"></i></button>
        </form>
        <div class="saved-toolbar__controls">
          <label class="saved-sort">
            <span>Sort by</span>
            <select id="saved-sort" aria-label="Sort quotations">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="amount-high">Highest amount</option>
              <option value="amount-low">Lowest amount</option>
            </select>
          </label>
        </div>
      </div>

      <section class="saved-workspace" aria-label="Saved quotations and preview">
        <section class="saved-list-panel" aria-labelledby="saved-list-title">
          <h2 id="saved-list-title">Past Saved Quotation</h2>
          <div class="saved-table-scroll">
            <table class="saved-table">
              <thead>
                <tr>
                  <th scope="col" class="col-center select-col"><input id="saved-select-all" type="checkbox" aria-label="Select all filtered quotations"></th>
                  <th scope="col">Quotation No.</th>
                  <th scope="col">Company</th>
                  <th scope="col">Saved Date</th>
                  <th scope="col">Created by</th>
                  <th scope="col">Status</th>
                  <th scope="col">Total Amount</th>
                  <th scope="col" id="th-action">Action</th>
                </tr>
              </thead>
              <tbody id="saved-quotation-rows"></tbody>
            </table>
          </div>
          <nav class="saved-pagination" id="saved-pagination" aria-label="Saved quotation pages"></nav>
          <footer class="saved-list-footer">
            <div class="saved-selection-info">
              <strong id="saved-selection-count">0 quotations selected</strong>
              <span>Click rows to select multiple; click a selected row again to deselect.</span>
            </div>
            <div class="saved-bulk-actions">
              <button class="button button--ghost" id="saved-deselect-all" type="button" hidden>Deselect all</button>
              <label class="saved-bulk-status">Status
                <select id="saved-bulk-status" aria-label="Bulk quotation status">
                  <option value="Pending">Pending</option>
                  <option value="Ordered">Ordered</option>
                  <option value="Sent">Sent</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </label>
              <button class="button button--ghost" id="apply-bulk-status" type="button" disabled>Apply status</button>
              <button class="button button--danger-outline" id="delete-selected" type="button" disabled>
                <i data-icon="trash" data-size="14"></i> Delete selected
              </button>
            </div>
          </footer>
        </section>

        <section class="saved-preview-panel" aria-labelledby="saved-preview-title">
          <header class="saved-preview-heading">
            <h2 id="saved-preview-title">Quotation Preview</h2>
            <div class="saved-preview-client">
              <div><strong id="preview-client">Select a quotation</strong><span id="preview-number"></span><small id="approval-state" class="approval-state"></small></div>
            </div>
          </header>

          <div class="saved-paper-wrap">
            <article class="saved-paper" id="quotation-paper" aria-label="Quotation document preview"></article>
          </div>

          <footer class="saved-preview-actions">
            <button class="button button--danger-outline button--icon" id="delete-current" type="button" aria-label="Delete quotation" disabled>
              <i data-icon="trash" data-size="16"></i>
            </button>
            <button class="button button--ghost" id="edit-current" type="button" disabled>
              <i data-icon="pencil" data-size="14"></i> Edit quotation
            </button>
            <button class="button button--ghost" id="print-preview" type="button" disabled>
              <i data-icon="eye" data-size="14"></i> Preview Quotation
            </button>
          </footer>
          <div class="saved-approval-bar" id="approval-bar" aria-label="Download, approval and e-mail">
            <button class="button button--ghost button--icon" id="download-current" type="button" aria-label="Download quotation" disabled><i data-icon="download" data-size="16"></i></button>
            <button class="button button--ghost" id="request-approval" type="button" disabled>Request approval</button>
            <button class="button" id="approve-current" type="button" hidden>Approve</button>
            <button class="button button--danger-outline" id="reject-current" type="button" hidden>Reject</button>
            <button class="button" id="send-current" type="button" disabled><i data-icon="send" data-size="14"></i> Send via email</button>
          </div>
          <p class="saved-readonly-note" id="approval-note">Select Edit quotation to update this saved record.</p>
        </section>
      </section>
    </main>
<?php page_shell_end(); ?>

  <dialog class="pdf-preview-dialog" id="pdf-preview-dialog" aria-label="Quotation PDF preview">
    <section class="pdf-viewer">
      <header class="pdf-viewer-toolbar">
        <div class="pdf-viewer-title"><strong>Quotation Preview</strong><span id="pdf-quotation-number"></span></div>
        <div class="pdf-viewer-controls" aria-label="Preview controls">
          <button class="pdf-control" id="pdf-page-previous" type="button" aria-label="Previous page" disabled><i data-icon="back" data-size="14"></i></button>
          <span class="pdf-page-count" id="pdf-page-count" aria-live="polite">1 / 1</span>
          <button class="pdf-control" id="pdf-page-next" type="button" aria-label="Next page" disabled><i data-icon="arrowRight" data-size="14"></i></button>
          <button class="pdf-print-button pdf-icon-button" id="pdf-download" type="button" aria-label="Download quotation PDF"><i data-icon="download" data-size="16"></i></button>
          <button class="pdf-print-button pdf-icon-button" id="pdf-print" type="button" aria-label="Print quotation"><i data-icon="printer" data-size="16"></i></button>
          <button class="pdf-close-button" id="pdf-preview-close" type="button" aria-label="Close preview"><i data-icon="x" data-size="16"></i></button>
        </div>
      </header>
      <div class="pdf-viewer-canvas" id="pdf-preview-pages"></div>
    </section>
  </dialog>

  <dialog class="modal saved-dialog" id="status-dialog" aria-labelledby="status-title">
    <form id="status-form">
      <div class="modal__body">
        <h2 id="status-title">Edit quotation status</h2>
        <p class="modal__lead" id="status-quotation-label"></p>
        <label class="field saved-dialog-field" for="status-value">Status</label>
        <select class="input" id="status-value">
          <option>Pending</option>
          <option>Ordered</option>
          <option>Sent</option>
          <option>Cancelled</option>
        </select>
      </div>
      <div class="modal__foot">
        <button class="button button--ghost" type="button" data-close>Cancel</button>
        <button class="button" type="submit">Save status</button>
      </div>
    </form>
  </dialog>

  <dialog class="modal saved-dialog" id="send-dialog" aria-labelledby="send-title">
    <form id="send-form" novalidate>
      <div class="modal__body">
        <h2 id="send-title">Send via email</h2>
        <p class="modal__lead" id="send-quotation-label"></p>
        <label class="field saved-dialog-field" for="send-to">Send to (email address)</label>
        <input class="input" id="send-to" type="email" maxlength="190" autocomplete="off" placeholder="client@company.com">
        <p class="field__error" id="send-to-error" hidden></p>
        <label class="field saved-dialog-field" for="send-message">Message (optional)</label>
        <textarea class="input input--area" id="send-message" rows="3" maxlength="1000" placeholder="A short note to include above the quotation"></textarea>
        <p class="modal__lead">The quotation is attached as a PDF.</p>
      </div>
      <div class="modal__foot">
        <button class="button button--ghost" type="button" data-close>Cancel</button>
        <button class="button" type="submit" id="send-submit">Send</button>
      </div>
    </form>
  </dialog>

  <dialog class="modal saved-dialog" id="decision-dialog" aria-labelledby="decision-title">
    <form id="decision-form">
      <div class="modal__body">
        <h2 id="decision-title">Reject approval request</h2>
        <p class="modal__lead" id="decision-label"></p>
        <label class="field saved-dialog-field" for="decision-note">Note for the employee (optional)</label>
        <textarea class="input input--area" id="decision-note" rows="3" maxlength="300"></textarea>
      </div>
      <div class="modal__foot">
        <button class="button button--ghost" type="button" data-close>Cancel</button>
        <button class="button" type="submit">Reject</button>
      </div>
    </form>
  </dialog>

  <dialog class="modal saved-dialog" id="delete-dialog" aria-labelledby="saved-delete-title">
    <div class="modal__body">
      <h2 id="saved-delete-title">Delete quotation?</h2>
      <p class="modal__lead" id="saved-delete-message">This saved quotation will be moved to the Archive.</p>
    </div>
    <div class="modal__foot">
      <button class="button button--ghost" type="button" data-close>Cancel</button>
      <button class="button" id="confirm-saved-delete" type="button">Delete</button>
    </div>
  </dialog>
<?php page_end(); ?>