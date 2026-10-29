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
          <input class="input" id="current-password" type="password" autocomplete="current-password" aria-describedby="current-password-error">
          <p class="field__error" id="current-password-error" hidden></p>
        </div>

        <div class="field">
          <label for="new-password">New password</label>
          <input class="input" id="new-password" type="password" autocomplete="new-password" aria-describedby="new-password-error">
          <p class="field__error" id="new-password-error" hidden></p>
        </div>

        <div class="field">
          <label for="confirm-password">Confirm password</label>
          <input class="input" id="confirm-password" type="password" autocomplete="new-password" aria-describedby="confirm-password-error">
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