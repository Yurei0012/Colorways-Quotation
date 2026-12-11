<?php
require __DIR__ . '/includes/layout.php';
page_start(['title' => 'Employees', 'page' => 'employees', 'role' => 'admin', 'crumb' => 'Employees', 'js' => 'employees.js']);
?>
    <main class="content">
      <div class="page-head">
        <div class="page-head__copy">
          <h1>Welcome Admin</h1>
          <p class="page-head__description">Manage employee accounts, workspace access, and password resets.</p>
        </div>
        <div class="search">
          <i data-icon="search" data-size="16"></i>
          <input id="search" type="text" maxlength="100" placeholder="Search" aria-label="Search employees" autocomplete="off">
        </div>
        <p class="count" id="count" aria-live="polite"></p>
        <div class="bulk-bar" id="employee-bulk-bar" hidden>
          <span id="employee-selected-count">0 selected</span>
          <button class="button button--ghost button--sm" type="button" id="employee-deselect-all">Deselect all</button>
          <button class="button button--ghost button--sm" type="button" id="employee-bulk-access">Change access</button>
          <button class="button button--danger-outline button--sm" type="button" id="employee-bulk-delete">Archive selected</button>
        </div>
        <div class="page-actions">
          <a class="button" href="log.php"><i data-icon="list" data-size="14"></i> Activity Logs</a>
        </div>
      </div>

      <div class="emp-layout">
        <section class="emp-list" aria-label="Registered employees">
          <div class="table-wrap">
            <table class="data">
              <thead>
                <tr>
                  <th scope="col" class="col-center select-col"><input id="employee-select-all" type="checkbox" aria-label="Select all filtered employees"></th>
                  <th scope="col">Employee Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Password reset</th>
                  <th scope="col">Workspace Edit Access</th>
                  <th scope="col" class="col-center">Actions</th>
                  <th scope="col" class="col-center">Delete Account</th>
                </tr>
              </thead>
              <tbody id="employee-rows"></tbody>
            </table>
          </div>
        </section>

        <aside class="emp-register" aria-labelledby="register-title">
          <h2 id="register-title" class="title">Register</h2>
          <div class="rainbow"></div>
          <p class="subtitle">Register an employee. A temporary password is created and e-mailed to them with their username.</p>

          <form id="register-form" novalidate>
            <div class="field">
              <label for="email">Email (username)</label>
              <input class="input" id="email" type="email" maxlength="190" placeholder="name@company.com" autocomplete="off" aria-describedby="email-error">
              <p class="field__error" id="email-error" hidden></p>
            </div>

            <div class="field">
              <label for="name">Name</label>
              <input class="input" id="name" type="text" maxlength="100" placeholder="Name" autocomplete="off" aria-describedby="name-error">
              <p class="field__error" id="name-error" hidden></p>
            </div>

            <fieldset class="access-pick">
              <legend>Workspace access</legend>
              <div class="access-pick__menu" id="access"></div>
            </fieldset>

            <button class="btn" type="submit" id="register">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 2-11 11"/><path d="M22 2 15 22l-4-9-9-4z"/></svg>
              <span class="btn__label">Register &amp; e-mail details</span>
            </button>

            <p class="message" id="form-message" role="status" aria-live="polite" hidden></p>
          </form>
        </aside>
      </div>
    </main>
<?php page_shell_end(); ?>

  <!-- Delete confirmation -->
  <dialog class="modal" id="delete-dialog" aria-labelledby="delete-title">
    <div class="modal__body">
      <h2 id="delete-title">Delete account?</h2>
      <p class="modal__lead" id="delete-text"></p>
    </div>
    <div class="modal__foot">
      <button class="button button--ghost" type="button" data-close>Cancel</button>
      <button class="button" type="button" id="confirm-delete">Delete</button>
    </div>
  </dialog>
  <dialog class="modal" id="employee-access-dialog" aria-labelledby="employee-access-title">
    <form id="employee-access-form">
      <div class="modal__body">
        <h2 id="employee-access-title">Change selected employee access</h2>
        <p class="modal__lead" id="employee-access-lead"></p>
        <div class="access-pick__menu" id="employee-bulk-access-menu"></div>
      </div>
      <div class="modal__foot">
        <button class="button button--ghost" type="button" data-close>Cancel</button>
        <button class="button" type="submit">Apply access</button>
      </div>
    </form>
  </dialog>
  <!-- Shown when the e-mail could not be sent: the admin has to hand the temporary password over -->
  <dialog class="modal" id="credentials-dialog" aria-labelledby="credentials-title">
    <div class="modal__body">
      <h2 id="credentials-title">Account created</h2>
      <p class="modal__lead" id="credentials-lead"></p>
      <dl class="details">
        <dt>Username</dt><dd id="cred-user"></dd>
        <dt>Temporary password</dt><dd id="cred-pass" class="mono"></dd>
      </dl>
    </div>
    <div class="modal__foot">
      <button class="button button--ghost" type="button" id="cred-copy">Copy details</button>
      <button class="button" type="button" data-close>Done</button>
    </div>
  </dialog>

<?php page_end(); ?>