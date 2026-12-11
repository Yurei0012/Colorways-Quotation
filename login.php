<?php
require __DIR__ . '/includes/layout.php';
public_start(['title' => 'Sign in', 'js' => 'script.js']);
?>
  <main class="login">

    <!-- Left: brand + how it works -->
    <section class="hero">
      <a class="logo" href="index.html" aria-label="Colorways home">
        <img class="logo__img" src="Images/colorwaysLogo.jpg" alt="Colorways">
      </a>

      <div class="hero__copy">
        <h1 class="tagline"><span class="c-red">Request.</span> <span class="c-yellow">Quote.</span> <span class="c-blue">Receive.</span></h1>
        <p>A simpler way to manage your quotations from request to delivery.</p>
        <div class="rainbow"></div>
      </div>

      <div class="steps">
        <article class="step">
          <div class="step__head">
            <h2>Request</h2>
          </div>
          <p>Submit your needs and tell us what products or services you're looking for.</p>
        </article>

        <article class="step">
          <div class="step__head">
            <h2>Quote</h2>
          </div>
          <p>Review clear pricing and receive a quotation tailored to your requirements.</p>
        </article>

        <article class="step">
          <div class="step__head">
            <h2>Receive</h2>
          </div>
          <p>Review clear pricing and receive a quotation tailored to your requirements.</p>
        </article>
      </div>
    </section>

    <!-- Right: sign-in form -->
    <section class="panel">
      <form class="form" id="login-form" novalidate>
        <div class="form__head">
          <h2 class="title">Welcome back</h2>
          <div class="rainbow"></div>
          <p class="subtitle">Sign in to Colorways Quotation System</p>
        </div>

        <div class="field">
          <label for="account">Account</label>
          <input class="input" id="account" name="account" type="text" maxlength="190" autocomplete="username" aria-describedby="account-error">
          <p class="field__error" id="account-error" hidden></p>
        </div>

        <div class="field">
          <label for="password">Password</label>
          <div class="input-wrap">
            <input class="input" id="password" name="password" type="password" maxlength="128" autocomplete="current-password" aria-describedby="password-error">
            <button class="eye" type="button" data-toggle-password="password" aria-label="Show password" aria-pressed="false">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><line class="slash" x1="4" y1="20" x2="20" y2="4"/></svg>
            </button>
          </div>
          <p class="field__error" id="password-error" hidden></p>
        </div>

        <div class="options">
          <label class="check"><input type="checkbox" id="remember" name="remember"> Remember me</label>
          <a class="link" href="forgot-password.php">Forgot Password?</a>
        </div>

        <button class="btn" type="submit" id="sign-in">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
          <span class="btn__label">Sign In</span>
        </button>

        <p class="message" id="form-message" role="status" aria-live="polite" hidden></p>

        <p class="help">If you encounter any difficulties please contact the developers using this contact number 986-989-698</p>
      </form>
    </section>

  </main>
  <dialog class="auth-code-dialog" id="login-code-dialog" aria-labelledby="login-code-title" aria-describedby="login-code-description">
    <form id="login-code-form" novalidate>
      <h2 id="login-code-title">Check your email</h2>
      <p id="login-code-description">Enter the six-digit sign-in code we sent to your email.</p>
      <p class="auth-code-dialog__sent" id="login-code-sent"></p>
      <div class="field">
        <label for="login-code">Verification code</label>
        <input class="input" id="login-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" aria-describedby="login-code-error">
        <p class="field__error" id="login-code-error" hidden></p>
      </div>
      <label class="check auth-code-dialog__trust">
        <input type="checkbox" id="trust-device">
        Remember this device for 7 days
      </label>
      <p class="auth-code-dialog__error" id="login-code-form-error" role="status" aria-live="polite" hidden></p>
      <div class="auth-code-dialog__actions">
        <button class="button button--ghost" type="button" id="login-code-cancel">Cancel</button>
        <button class="text-btn" type="button" id="login-code-resend">Resend code</button>
        <button class="button" type="submit" id="login-code-submit">Verify &amp; Sign In</button>
      </div>
    </form>
  </dialog>
<?php public_end(); ?>