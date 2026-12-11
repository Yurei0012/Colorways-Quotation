<?php
require __DIR__ . '/includes/layout.php';
public_start(['title' => 'Choose a new password', 'bodyclass' => 'page-forgot', 'mustchange' => '1', 'js' => 'change-password.js']);
?>
  <main class="forgot">

    <a class="logo" href="index.html" aria-label="Colorways home">
      <img class="logo__img" src="Images/colorwaysLogo.jpg" alt="Colorways">
    </a>

    <section class="card">
      <form class="form" id="change-form" novalidate>
        <div class="form__head">
          <h1 class="title">New password</h1>
          <div class="rainbow"></div>
          <p class="subtitle">Your account was created with a temporary password. Choose your own to continue.</p>
        </div>

        <div class="field">
          <label for="current-password">Temporary password</label>
          <div class="input-wrap">
            <input class="input" id="current-password" type="password" maxlength="128" autocomplete="current-password" aria-describedby="current-password-error">
            <button class="eye" type="button" data-toggle-password="current-password" aria-label="Show password" aria-pressed="false">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><line class="slash" x1="4" y1="20" x2="20" y2="4"/></svg>
            </button>
          </div>
          <p class="field__error" id="current-password-error" hidden></p>
        </div>

        <div class="field">
          <label for="new-password">New password</label>
          <div class="input-wrap">
            <input class="input" id="new-password" type="password" maxlength="128" autocomplete="new-password" aria-describedby="new-password-hint new-password-error">
            <button class="eye" type="button" data-toggle-password="new-password" aria-label="Show password" aria-pressed="false">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><line class="slash" x1="4" y1="20" x2="20" y2="4"/></svg>
            </button>
          </div>
          <p class="subtitle" id="new-password-hint">Use at least 8 characters, including an uppercase letter, a number, and a special symbol.</p>
          <p class="field__error" id="new-password-error" hidden></p>
        </div>

        <div class="field">
          <label for="confirm-password">Confirm password</label>
          <div class="input-wrap">
            <input class="input" id="confirm-password" type="password" maxlength="128" autocomplete="new-password" aria-describedby="confirm-password-error">
            <button class="eye" type="button" data-toggle-password="confirm-password" aria-label="Show password" aria-pressed="false">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><line class="slash" x1="4" y1="20" x2="20" y2="4"/></svg>
            </button>
          </div>
          <p class="field__error" id="confirm-password-error" hidden></p>
        </div>

        <button class="btn" type="submit" id="save">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
          <span class="btn__label">Save and continue</span>
        </button>

        <p class="message" id="form-message" role="status" aria-live="polite" hidden></p>
        <p class="help help--plain"><a class="link" href="login.php" id="cancel">Sign out</a></p>
      </form>
    </section>

  </main>
<?php public_end(); ?>