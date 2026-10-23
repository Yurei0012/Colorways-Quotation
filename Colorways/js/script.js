/* Colorways Quotation System — behaviour for sign-in + forgot password.
   Swap the stubs in the `api` object for real requests when the backend is ready. */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /* ---------- Server API ---------- */

  const api = {
    async signIn({ account, password, rememberMe }) {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account, password, rememberMe }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Unable to sign in. Please try again.");
      if (!window.ColorwaysAuth.start(data.user)) throw new Error("Your account cannot access a workspace.");
      return data.user;
    },
    async sendCode() { throw new Error("Password recovery is not connected yet."); },
    async resetPassword() { throw new Error("Password recovery is not connected yet."); },
  };

  /* ---------- Helpers ---------- */

  const isEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

  function setError(input, message) {
    const field = input.closest(".field");
    const error = field && $(".field__error", field);
    input.setAttribute("aria-invalid", "true");
    if (error) {
      error.textContent = message;
      error.hidden = false;
    }
  }

  function clearError(input) {
    const field = input.closest(".field");
    const error = field && $(".field__error", field);
    input.removeAttribute("aria-invalid");
    if (error) {
      error.textContent = "";
      error.hidden = true;
    }
  }

  function clearErrors(form) {
    $$("[aria-invalid]", form).forEach(clearError);
  }

  function showMessage(el, text, type) {
    el.textContent = text;
    el.className = `message message--${type}`;
    el.hidden = false;
  }

  function hideMessage(el) {
    el.hidden = true;
    el.textContent = "";
  }

  function setBusy(button, busy, busyLabel) {
    const label = $(".btn__label", button);
    if (busy) {
      button.dataset.label = label.textContent;
      label.textContent = busyLabel;
      button.disabled = true;
    } else {
      label.textContent = button.dataset.label || label.textContent;
      button.disabled = false;
    }
  }

  function focusFirstInvalid(form) {
    const first = $("[aria-invalid='true']", form);
    if (first) first.focus();
  }

  /* Clear a field's error as soon as the user edits it */
  $$("form").forEach((form) => {
    form.addEventListener("input", (event) => {
      if (event.target.matches("[aria-invalid]")) clearError(event.target);
    });
  });

  /* ---------- Pop-up alert (restricted account) ---------- */

  const LOCK_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

  /** Shows the "account restricted" pop-up. `onClose` runs once it has been dismissed. */
  function showRestrictedPopup(onClose) {
    const text = window.ColorwaysAuth.RESTRICTED_MESSAGE;
    const dialog = document.createElement("dialog");
    if (typeof dialog.showModal !== "function") {
      window.alert(text); // very old browser: a plain alert still blocks and informs
      if (onClose) onClose();
      return;
    }

    dialog.className = "alert-dialog";
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("aria-labelledby", "restricted-title");
    dialog.setAttribute("aria-describedby", "restricted-text");
    dialog.innerHTML = `
      <div class="alert-dialog__icon">${LOCK_ICON}</div>
      <h2 id="restricted-title">Account restricted</h2>
      <p id="restricted-text"></p>
      <button class="btn" type="button"><span class="btn__label">OK</span></button>`;
    $("#restricted-text", dialog).textContent = text;

    $(".btn", dialog).addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener("close", () => {
      dialog.remove();
      if (onClose) onClose();
    });

    document.body.append(dialog);
    dialog.showModal();
  }

  /* ---------- Show / hide password ---------- */

  $$("[data-toggle-password]").forEach((button) => {
    const input = document.getElementById(button.dataset.togglePassword);
    if (!input) return;

    button.addEventListener("click", () => {
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      button.classList.toggle("is-revealed", reveal);
      button.setAttribute("aria-pressed", String(reveal));
      button.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
    });
  });

  /* ---------- Sign-in page ---------- */

  const loginForm = $("#login-form");

  if (loginForm) {
    const account = $("#account");
    const password = $("#password");
    const rememberMe = $("#remember-me");
    const message = $("#form-message");
    const submit = $("#sign-in");
    const rememberedAccountKey = "colorways.account";

    try {
      const rememberedAccount = localStorage.getItem(rememberedAccountKey);
      if (rememberedAccount) {
        account.value = rememberedAccount;
        rememberMe.checked = true;
      }
    } catch (_) { /* storage may be unavailable */ }

    rememberMe.addEventListener("change", () => {
      if (!rememberMe.checked) {
        try { localStorage.removeItem(rememberedAccountKey); } catch (_) { /* ignore storage errors */ }
      }
    });

    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearErrors(loginForm);
      hideMessage(message);

      if (!account.value.trim()) setError(account, "Please enter your account.");
      if (!password.value) setError(password, "Please enter your password.");
      if ($("[aria-invalid='true']", loginForm)) return focusFirstInvalid(loginForm);

      let redirecting = false;
      setBusy(submit, true, "Signing in…");
      try {
        const identity = await api.signIn({ account: account.value.trim(), password: password.value, rememberMe: rememberMe.checked });
        if (rememberMe.checked) {
          try { localStorage.setItem(rememberedAccountKey, account.value.trim()); } catch (_) { /* ignore storage errors */ }
        }
        showMessage(message, "Signed in. Redirecting…", "success");
        redirecting = true;
        window.location.href = window.ColorwaysAuth.homeFor(identity);
      } catch (error) {
        showMessage(message, error.message || "Unable to sign in. Please try again.", "error");
        if (error.restricted) {
          showRestrictedPopup(() => account.focus());
        } else {
          password.focus();
          password.select();
        }
      } finally {
        if (!redirecting) setBusy(submit, false);
      }
    });

    // Sent back here because an admin removed this employee's last access while they were signed in.
    if (window.ColorwaysAuth.takeNotice() === "restricted") {
      showMessage(message, window.ColorwaysAuth.RESTRICTED_MESSAGE, "error");
      showRestrictedPopup(() => account.focus());
    }
  }

  /* ---------- Forgot-password page ---------- */

  const forgotForm = $("#forgot-form");

  if (forgotForm) {
    const email = $("#email");
    const code = $("#code");
    const newPassword = $("#new-password");
    const confirmPassword = $("#confirm-password");
    const sendCode = $("#send-code");
    const confirm = $("#confirm");
    const message = $("#form-message");
    const COOLDOWN_SECONDS = 60;
    let cooldownTimer = null;

    function startCooldown() {
      const label = $(".btn__label", sendCode);
      let left = COOLDOWN_SECONDS;
      clearInterval(cooldownTimer);
      sendCode.disabled = true;

      const tick = () => {
        if (left <= 0) {
          clearInterval(cooldownTimer);
          label.textContent = "Send Code";
          sendCode.disabled = false;
          return;
        }
        label.textContent = `Resend in ${left}s`;
        left -= 1;
      };

      tick();
      cooldownTimer = setInterval(tick, 1000);
    }

    sendCode.addEventListener("click", async () => {
      clearError(email);
      hideMessage(message);

      const value = email.value.trim();
      if (!isEmail(value)) {
        setError(email, "Enter a valid work email.");
        email.focus();
        return;
      }

      setBusy(sendCode, true, "Sending…");
      try {
        await api.sendCode(value);
        setBusy(sendCode, false);
        startCooldown();
        showMessage(message, `We sent a verification code to ${value}.`, "success");
        code.focus();
      } catch (error) {
        setBusy(sendCode, false);
        showMessage(message, error.message || "Couldn't send the code. Please try again.", "error");
      }
    });

    forgotForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearErrors(forgotForm);
      hideMessage(message);

      if (!isEmail(email.value.trim())) setError(email, "Enter a valid work email.");
      if (!/^\d{4,8}$/.test(code.value.trim())) setError(code, "Enter the verification code from your email.");
      if (newPassword.value.length < 8) setError(newPassword, "Use at least 8 characters.");
      if (confirmPassword.value !== newPassword.value) setError(confirmPassword, "Passwords don't match.");
      if ($("[aria-invalid='true']", forgotForm)) return focusFirstInvalid(forgotForm);

      setBusy(confirm, true, "Updating…");
      try {
        await api.resetPassword({
          email: email.value.trim(),
          code: code.value.trim(),
          password: newPassword.value,
        });
        showMessage(message, "Password updated. Redirecting to sign in…", "success");
        confirm.disabled = true;
        setTimeout(() => { window.location.href = "index.html"; }, 1500);
      } catch (error) {
        setBusy(confirm, false);
        showMessage(message, error.message || "Couldn't reset your password. Please try again.", "error");
      }
    });
  }
})();
