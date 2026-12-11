<?php
require __DIR__ . '/includes/layout.php';
page_start(['title' => 'Settings', 'page' => 'settings', 'access' => 'settings', 'crumb' => 'Settings', 'js' => 'settings.js']);
?>
    <main class="content">
      <header class="settings-head">
        <h1>Settings</h1>
        <p id="settings-lead">Update personal details, change passwords, download back-ups, and send back-up data to the owner.</p>
      </header>

      <div class="settings">

        <!-- Personal details -->
        <section class="setting" aria-labelledby="personal-title">
          <div class="setting__head">
            <span class="setting__icon" data-icon="userCircle" data-size="22" aria-hidden="true"></span>
            <div class="setting__text">
              <h2 id="personal-title">Personal Details</h2>
              <p>Update your personal details and email address.</p>
            </div>
          </div>
          <form class="setting__form" id="personal-form" novalidate>
            <div class="field">
              <label for="name">Name</label>
              <input class="input" id="name" name="name" type="text" maxlength="100" autocomplete="name" aria-describedby="name-error">
              <p class="field__error" id="name-error" hidden></p>
            </div>
            <div class="field">
              <label for="email">Email</label>
              <input class="input" id="email" name="email" type="email" maxlength="190" autocomplete="email" aria-describedby="email-error">
              <p class="field__error" id="email-error" hidden></p>
            </div>
            <button class="button" type="submit">Save Changes</button>
          </form>
        </section>

        <!-- Change password -->
        <section class="setting" aria-labelledby="password-title">
          <div class="setting__head">
            <span class="setting__icon" data-icon="asterisk" data-size="22" aria-hidden="true"></span>
            <div class="setting__text">
              <h2 id="password-title">Change Password</h2>
              <p>Update your current password.</p>
            </div>
          </div>
          <form class="setting__form setting__form--3" id="password-form" novalidate>
            <div class="field">
              <label for="current-password">Current Password</label>
              <div class="input-wrap">
                <input class="input" id="current-password" name="current-password" type="password" maxlength="128" autocomplete="current-password" aria-describedby="current-password-error">
                <button class="eye" type="button" data-toggle-password="current-password" aria-label="Show password" aria-pressed="false">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><line class="slash" x1="4" y1="20" x2="20" y2="4"/></svg>
                </button>
              </div>
              <p class="field__error" id="current-password-error" hidden></p>
            </div>
            <div class="field">
              <label for="new-password">New Password</label>
              <div class="input-wrap">
                <input class="input" id="new-password" name="new-password" type="password" maxlength="128" autocomplete="new-password" aria-describedby="new-password-error">
                <button class="eye" type="button" data-toggle-password="new-password" aria-label="Show password" aria-pressed="false">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><line class="slash" x1="4" y1="20" x2="20" y2="4"/></svg>
                </button>
              </div>
              <p class="field__error" id="new-password-error" hidden></p>
            </div>
            <div class="field">
              <label for="confirm-password">Confirm Password</label>
              <div class="input-wrap">
                <input class="input" id="confirm-password" name="confirm-password" type="password" maxlength="128" autocomplete="new-password" aria-describedby="confirm-password-error">
                <button class="eye" type="button" data-toggle-password="confirm-password" aria-label="Show password" aria-pressed="false">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><line class="slash" x1="4" y1="20" x2="20" y2="4"/></svg>
                </button>
              </div>
              <p class="field__error" id="confirm-password-error" hidden></p>
            </div>
            <button class="button" type="submit">Change Password</button>
          </form>
        </section>

        <!-- Database backup (available to administrators and explicitly authorized employees) -->
        <section class="setting" aria-labelledby="backup-title">
          <div class="setting__head">
            <span class="setting__icon" data-icon="database" data-size="22" aria-hidden="true"></span>
            <div class="setting__text">
              <h2 id="backup-title">Database backup</h2>
              <p>Save a full SQL backup of all database tables and records to a location you choose. Store the file securely.</p>
            </div>
            <button class="button setting__action" type="button" id="download-backup"><i data-icon="download" data-size="14"></i> Download</button>
          </div>
        </section>

        <!-- Send backup to owner (available to signed-in users) -->
        <section class="setting" aria-labelledby="send-title">
          <div class="setting__head">
            <span class="setting__icon" data-icon="mail" data-size="22" aria-hidden="true"></span>
            <div class="setting__text">
              <h2 id="send-title">Send back up to owner</h2>
              <p>Open a Gmail draft addressed to the workspace owner. Attach your downloaded backup before sending.</p>
            </div>
            <button class="button setting__action" type="button" id="open-draft">Open Email Draft</button>
          </div>
        </section>

        <!-- Quotation terms (administrator only) -->
        <section class="setting" data-admin-only aria-labelledby="terms-title-row">
          <div class="setting__head">
            <span class="setting__icon" data-icon="pageFooter" data-size="22" aria-hidden="true"></span>
            <div class="setting__text">
              <h2 id="terms-title-row">Terms &amp; Conditions</h2>
              <p>Update the terms shown in quotation documents. The current PDF footer stays unchanged.</p>
            </div>
            <button class="button setting__action" type="button" id="open-terms">Update Terms</button>
          </div>
        </section>

        <!-- PDF footer (administrator only) -->
        <section class="setting" data-admin-only aria-labelledby="footer-title-row">
          <div class="setting__head">
            <span class="setting__icon" data-icon="pageFooter" data-size="22" aria-hidden="true"></span>
            <div class="setting__text">
              <h2 id="footer-title-row">Update Footer</h2>
              <p>Update the footer printed at the bottom of quotation PDFs.</p>
            </div>
            <button class="button setting__action" type="button" id="open-footer">Update Footer</button>
          </div>
        </section>

        <!-- Session timeout (administrator only) -->
        <section class="setting" data-admin-only aria-labelledby="timeout-title">
          <div class="setting__head">
            <span class="setting__icon" data-icon="clock" data-size="22" aria-hidden="true"></span>
            <div class="setting__text">
              <h2 id="timeout-title">Session Timeout</h2>
              <p>When the system is left idle for this long, everyone is signed out and sent back to the login page. Use 0 to turn it off.</p>
            </div>
          </div>
          <form class="setting__form setting__form--1" id="timeout-form" novalidate>
            <div class="field">
              <label for="timeout-minutes">Idle time before sign-out (minutes)</label>
              <input class="input" id="timeout-minutes" name="timeout-minutes" type="number" min="0" max="720" step="1" inputmode="numeric" aria-describedby="timeout-error">
              <p class="field__error" id="timeout-error" hidden></p>
            </div>
            <button class="button" type="submit">Save Timeout</button>
          </form>
        </section>

        <section class="setting" data-admin-only aria-labelledby="login-security-title">
          <div class="setting__head">
            <span class="setting__icon" data-icon="shield" data-size="22" aria-hidden="true"></span>
            <div class="setting__text">
              <h2 id="login-security-title">Sign-in verification</h2>
              <p id="login-security-desc">Require all accounts to enter a code sent to their email after their password. Email verification is enabled by default.</p>
            </div>
            <button class="switch" type="button" id="login-security-toggle" role="switch" aria-checked="true" aria-labelledby="login-security-title" aria-describedby="login-security-desc">
              <span class="switch__knob"></span>
            </button>
          </div>
        </section>

        <!-- Dark mode -->
        <section class="setting" aria-labelledby="dark-title">
          <div class="setting__head">
            <span class="setting__icon" data-icon="moon" data-size="22" aria-hidden="true"></span>
            <div class="setting__text">
              <h2 id="dark-title">Dark Mode</h2>
              <p id="dark-desc">Use darker appearance throughout your workspace.</p>
            </div>
            <button class="switch" type="button" id="dark-toggle" role="switch" aria-checked="false" aria-labelledby="dark-title" aria-describedby="dark-desc">
              <span class="switch__knob"></span>
            </button>
          </div>
        </section>

      </div>

      <p class="contact">If you encounter any difficulties please contact the developers using this contact number 696-969-696</p>
    </main>
<?php page_shell_end(); ?>

  <!-- Confirmation code for personal-detail changes -->
  <dialog class="modal" id="profile-code-dialog" aria-labelledby="profile-code-title">
    <form id="profile-code-form" novalidate>
      <div class="modal__body">
        <h2 id="profile-code-title">Confirm your changes</h2>
        <p class="modal__lead" id="profile-code-lead">Enter the 6-digit confirmation code we e-mailed you.</p>
        <div class="field">
          <label for="profile-code">Confirmation code</label>
          <input class="input" id="profile-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" aria-describedby="profile-code-error">
          <p class="field__error" id="profile-code-error" hidden></p>
        </div>
        <button class="text-btn" type="button" id="profile-code-resend">Send a new code</button>
      </div>
      <div class="modal__foot">
        <button class="button button--ghost" type="button" data-close>Cancel</button>
        <button class="button" type="submit" id="profile-code-submit">Confirm &amp; save</button>
      </div>
    </form>
  </dialog>

  <!-- Quotation terms editor (administrator only) -->
  <dialog class="modal" id="terms-dialog" data-admin-only aria-labelledby="terms-dialog-title">
    <form id="terms-form" novalidate>
      <div class="modal__body">
        <h2 id="terms-dialog-title">Update Terms &amp; Conditions</h2>
        <p class="modal__lead">Enter one clause per line. These terms appear in quotation previews and PDFs. The existing footer is unchanged.</p>

        <div class="field">
          <label for="terms-text">Terms &amp; Conditions</label>
          <textarea class="input input--area" id="terms-text" rows="7" maxlength="2000" required aria-describedby="terms-error"></textarea>
          <p class="field__error" id="terms-error" hidden></p>
        </div>
      </div>
      <div class="modal__foot">
        <button class="button button--ghost" type="button" data-close>Cancel</button>
        <button class="button" type="submit">Save Terms</button>
      </div>
    </form>
  </dialog>

  <!-- PDF footer editor (administrator only) -->
  <dialog class="modal" id="footer-dialog" data-admin-only aria-labelledby="footer-dialog-title">
    <form id="footer-form" novalidate>
      <div class="modal__body">
        <h2 id="footer-dialog-title">Update footer</h2>
        <p class="modal__lead">This is printed at the bottom of every quotation PDF.</p>

        <div class="field">
          <label for="footer-text">Footer text</label>
          <textarea class="input input--area" id="footer-text" rows="3" maxlength="300" placeholder="e.g. Colorways · 123 Sample St. · 0900 000 0000"></textarea>
        </div>

        <div class="field">
          <label for="footer-align">Alignment</label>
          <select class="input" id="footer-align">
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
          </select>
        </div>

        <label class="check footer-check"><input type="checkbox" id="footer-pages"> Show page numbers</label>

        <div class="field">
          <span class="field-label" id="preview-label">Preview</span>
          <div class="footer-preview" id="footer-preview" aria-labelledby="preview-label"></div>
        </div>
      </div>
      <div class="modal__foot">
        <button class="button button--ghost" type="button" data-close>Cancel</button>
        <button class="button" type="submit">Save footer</button>
      </div>
    </form>
  </dialog>
<?php page_end(); ?>