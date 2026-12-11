<?php
require __DIR__ . '/includes/layout.php';
public_start(['title' => 'Forgot password', 'bodyclass' => 'page-forgot', 'js' => 'script.js']);
?>
  <main class="forgot">

    <a class="logo" href="login.php" aria-label="Colorways home">
      <img class="logo__img" src="Images/colorwaysLogo.jpg" alt="Colorways">
    </a>

    <section class="card">
      <a class="back" href="login.php" aria-label="Back to sign in" title="Back to sign in">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
      </a>

      <form class="form" id="forgot-form" novalidate>
        <div class="form__head">
          <h1 class="title">Forgot Password</h1>
          <div class="rainbow"></div>
          <p class="subtitle">Retrieve your account.</p>
        </div>

        <div class="field">
          <label for="email">Work email</label>
          <input class="input" id="email" name="email" type="email" maxlength="190" placeholder="you@company.com" autocomplete="email" aria-describedby="email-error">
          <p class="field__error" id="email-error" hidden></p>
        </div>

        <div class="field">
          <label for="code">Verification Code</label>
          <input class="input" id="code" name="code" type="text" inputmode="numeric" maxlength="8" placeholder="Enter the code we emailed you" autocomplete="one-time-code" aria-describedby="code-error">
          <p class="field__error" id="code-error" hidden></p>
        </div>

        <button class="btn" type="button" id="send-code">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>
          <span class="btn__label">Send Code</span>
        </button>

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

        <button class="btn" type="submit" id="confirm">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
          <span class="btn__label">Confirm</span>
        </button>

        <p class="message" id="form-message" role="status" aria-live="polite" hidden></p>

        <p class="help help--plain">If you encounter any difficulties please contact the developers using this contact number 986-989-698</p>
      </form>
    </section>

  </main>
<?php public_end(); ?>