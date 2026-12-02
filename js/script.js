/* Colorways Quotation System — behaviour for sign-in + forgot password (talks to the Flask API). */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /* ---------- API ---------- */

    const http = window.ColorwaysAPI;

  const api = {
    // Real sign-in against the Flask server (MySQL accounts).
    async signIn({ account, password }) {
      try {
        return await window.ColorwaysAuth.signIn(account, password);
      } catch (error) {
        if (error.restricted) {
          const restricted = new Error(window.ColorwaysAuth.RESTRICTED_MESSAGE);
          restricted.restricted = true;
          throw restricted;
        }
        throw error;
      }
    },
    sendCode: (email) => http.post("/auth/forgot/send-code", { email }, { anonymous: true }),
    resetPassword: ({ email, code, password }) => http.post("/auth/forgot/reset", { email, code, password }, { anonymous: true }),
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

  /* ---------- Sign-in page ---------- */

  const loginForm = $("#login-form");

  if (loginForm) {
    const account = $("#account");
    const password = $("#password");
    const remember = $("#remember");
    const message = $("#form-message");
    const submit = $("#sign-in");
    const STORAGE_KEY = "colorways.account";
    let loginLockTimer = null;

    function formatCountdown(seconds) {
      const safeSeconds = Math.max(0, Number(seconds) || 0);
      const minutes = Math.floor(safeSeconds / 60);
      const remainder = safeSeconds % 60;
      return `${minutes}:${String(remainder).padStart(2, "0")}`;
    }

    function startLoginLock(seconds) {
      if (loginLockTimer) window.clearInterval(loginLockTimer);
      let remaining = Math.max(1, Number(seconds) || 1);
      setBusy(submit, false);
      submit.disabled = true;
      showMessage(message, `Too many failed attempts. Try again in ${formatCountdown(remaining)}.`, "error");
      loginLockTimer = window.setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          window.clearInterval(loginLockTimer);
          loginLockTimer = null;
          setBusy(submit, false);
          hideMessage(message);
          password.focus();
          return;
        }
        showMessage(message, `Too many failed attempts. Try again in ${formatCountdown(remaining)}.`, "error");
      }, 1000);
    }

    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        account.value = saved;
        remember.checked = true;
      }
    } catch (_) { /* storage unavailable — ignore */ }

    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearErrors(loginForm);
      hideMessage(message);

      if (!account.value.trim()) setError(account, "Please enter your account.");
      if (!password.value) setError(password, "Please enter your password.");
      if ($("[aria-invalid='true']", loginForm)) return focusFirstInvalid(loginForm);

      try {
        if (remember.checked) localStorage.setItem(STORAGE_KEY, account.value.trim());
        else localStorage.removeItem(STORAGE_KEY);
      } catch (_) { /* ignore */ }

      let redirecting = false;
      setBusy(submit, true, "Signing in…");
      try {
        await api.signIn({ account: account.value.trim(), password: password.value });
        showMessage(message, "Signed in. Redirecting…", "success");
        redirecting = true;
        window.location.href = window.ColorwaysAuth.homeFor(window.ColorwaysAuth.session());
      } catch (error) {
        showMessage(message, error.message || "Unable to sign in. Please try again.", "error");
        if (error.status === 429 && error.data && error.data.retryAfter) {
          startLoginLock(error.data.retryAfter);
        }
        if (error.restricted) {
          showRestrictedPopup(() => account.focus());
        } else {
          password.focus();
          password.select();
        }
      } finally {
        if (!redirecting) {
          if (!loginLockTimer) setBusy(submit, false);
          else submit.disabled = true;
        }
      }
    });

    // Sent back here because an admin removed this employee's last access while they were signed in.
    const notice = window.ColorwaysAuth.takeNotice();
    if (notice === "restricted") {
      showMessage(message, window.ColorwaysAuth.RESTRICTED_MESSAGE, "error");
      showRestrictedPopup(() => account.focus());
    } else if (notice === "idle") {
      showMessage(message, "You were signed out because the system was left idle. Please sign in again.", "error");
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
    let sendingCode = false;
    let cooldownUntil = 0;

    function startCooldown(seconds = COOLDOWN_SECONDS) {
      const label = $(".btn__label", sendCode);
      cooldownUntil = Date.now() + seconds * 1000;
      clearInterval(cooldownTimer);
      sendCode.disabled = true;

      const tick = () => {
        const left = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
        if (left <= 0) {
          clearInterval(cooldownTimer);
          cooldownTimer = null;
          label.textContent = "Send Code";
          sendCode.disabled = false;
          return;
        }
        label.textContent = `Resend in ${left}s`;
      };

      tick();
      cooldownTimer = setInterval(tick, 1000);
    }

    sendCode.addEventListener("click", async () => {
      if (sendingCode || sendCode.disabled) return;
      clearError(email);
      hideMessage(message);

      const value = email.value.trim();
      if (!isEmail(value)) {
        setError(email, "Enter a valid work email.");
        email.focus();
        return;
      }

      sendingCode = true;
      setBusy(sendCode, true, "Sending…");
      try {
        await api.sendCode(value);
        setBusy(sendCode, false);
        startCooldown();
        showMessage(message, `If ${value} has an account, we sent a verification code to it.`, "success");
        code.focus();
      } catch (error) {
        setBusy(sendCode, false);
        if (error.data && error.data.retryAfter) startCooldown(error.data.retryAfter);
        showMessage(message, error.message || "Couldn't send the code. Please try again.", "error");
      } finally {
        sendingCode = false;
      }
    });

    forgotForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearErrors(forgotForm);
      hideMessage(message);

      if (!isEmail(email.value.trim())) setError(email, "Enter a valid work email.");
      if (!/^\d{6}$/.test(code.value.trim())) setError(code, "Enter the verification code from your email.");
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
        setTimeout(() => { window.location.href = "login.php"; }, 1500);
      } catch (error) {
        setBusy(confirm, false);
        showMessage(message, error.message || "Couldn't reset your password. Please try again.", "error");
      }
    });
  }
})();
