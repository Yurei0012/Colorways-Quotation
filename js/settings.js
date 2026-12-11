/* Settings page — personal details, password, backups, quotation terms, dark mode. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return; // app.js bailed out because nobody is signed in
  const { $, $$, api, reportError, toast, fieldError, isPersonName, PERSON_NAME_ERROR, isAdmin, confirm: askConfirm } = app;
  const auth = window.ColorwaysAuth;
  const theme = window.ColorwaysTheme;
  const notificationTarget = app.takeNotificationTarget("settings");

  // Administrative settings are hidden here, and the server enforces these permissions too.
  if (!isAdmin) {
    $$("[data-admin-only]").forEach((el) => el.remove());
  }
  if (notificationTarget) {
    const headingId = {
      footer: "#footer-title-row",
      terms: "#terms-title-row",
      timeout: "#timeout-title",
      security: "#login-security-title",
    }[notificationTarget.id];
    const section = headingId && $(headingId).closest(".setting");
    app.highlightNotification(section);
  }

  /* ---------- Configuration ---------- */

  // Who the "Send back up to owner" draft is addressed to. Change this to the
  // workspace owner's real address.
  const OWNER_EMAIL = "imabnome@gmail.com";

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  /* ---------- Helpers ---------- */

  const pad = (n) => String(n).padStart(2, "0");

  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // The footer update is administrator-only. Besides removing it from an employee's page,
  // each footer handler re-checks the signed-in role at the moment it runs.
  function requireAdmin() {
    const me = auth.session();
    if (me && me.role === "admin") return true;
    toast("Only the administrator can do that.", 3500);
    return false;
  }

  function focusFirstInvalid(form) {
    const first = $("[aria-invalid='true']", form);
    if (first) first.focus();
    return Boolean(first);
  }

  // Clear a field's error as soon as the user edits it.
  [$("#personal-form"), $("#password-form")].forEach((form) => {
    form.addEventListener("input", (event) => {
      if (event.target.matches("[aria-invalid]")) fieldError(event.target, "");
    });
  });

  /* ---------- Personal details ---------- */

  const personalForm = $("#personal-form");
  const nameInput = $("#name");
  const emailInput = $("#email");

  const profile = auth.profile();
  nameInput.value = profile.name;
  emailInput.value = profile.email;

  personalForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    fieldError(nameInput, "");
    fieldError(emailInput, "");

    const name = nameInput.value.trim();
    const email = emailInput.value.trim();

    if (!name) fieldError(nameInput, "Enter your name.");
    else if (!isPersonName(name)) fieldError(nameInput, PERSON_NAME_ERROR);
    if (!EMAIL_RE.test(email)) {
      fieldError(emailInput, "Enter a valid email address.");
    }
    if (focusFirstInvalid(personalForm)) return;

    const current = auth.profile();
    const nameChanged = name !== current.name;
    const emailChanged = email.toLowerCase() !== current.email.toLowerCase();
    if (!nameChanged && !emailChanged) {
      toast("No changes to save.");
      return;
    }

    // Confirmation codes are sent to the address on the account now.
    pendingProfile = { name, email, emailChanged };
    pendingPassword = null;
    const sendButton = event.submitter || $("button[type='submit']", personalForm);
    if (await sendConfirmationCode("profile", sendButton)) openCodeDialog("profile");
  });

  /* ---------- Confirmation code for personal details ---------- */

  const codeDialog = $("#profile-code-dialog");
  const codeForm = $("#profile-code-form");
  const codeInput = $("#profile-code");
  const resendCodeButton = $("#profile-code-resend");
  let pendingProfile = null;
  let pendingPassword = null;
  let sendingCode = false;
  let codeCooldownTimer = null;

  function startCodeCooldown(seconds = 60) {
    const until = Date.now() + seconds * 1000;
    clearInterval(codeCooldownTimer);
    const tick = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      if (!left) {
        clearInterval(codeCooldownTimer);
        codeCooldownTimer = null;
        resendCodeButton.disabled = false;
        resendCodeButton.textContent = "Send a new code";
        return;
      }
      resendCodeButton.disabled = true;
      resendCodeButton.textContent = `Resend in ${left}s`;
    };
    tick();
    codeCooldownTimer = setInterval(tick, 250);
  }

  async function sendConfirmationCode(purpose, triggerButton) {
    if (sendingCode) return false;
    sendingCode = true;
    const oldLabel = triggerButton ? triggerButton.textContent : "";
    if (triggerButton) {
      triggerButton.disabled = true;
      triggerButton.textContent = "Sending code…";
    }
    try {
      const endpoint = purpose === "password" ? "/profile/password/send-code" : "/profile/send-code";
      const result = await api.post(endpoint, {});
      startCodeCooldown();
      toast(`A confirmation code was sent to ${result.sentTo}.`, 5000);
      $("#profile-code-lead").textContent = `Enter the 6-digit code we sent to ${result.sentTo}. It expires in 10 minutes.`;
      return true;
    } catch (error) {
      if (error.data && error.data.retryAfter) startCodeCooldown(error.data.retryAfter);
      reportError(error);
      return false;
    } finally {
      sendingCode = false;
      if (triggerButton && triggerButton !== resendCodeButton) {
        triggerButton.disabled = false;
        triggerButton.textContent = oldLabel;
      } else if (triggerButton === resendCodeButton && !codeCooldownTimer) {
        triggerButton.disabled = false;
        triggerButton.textContent = oldLabel;
      }
    }
  }

  function openCodeDialog(purpose) {
    codeInput.value = "";
    fieldError(codeInput, "");
    $("#profile-code-title").textContent = purpose === "password" ? "Confirm your password change" : "Confirm your changes";
    $("#profile-code-submit").textContent = purpose === "password" ? "Confirm & change password" : "Confirm & save";
    codeDialog.showModal();
    codeInput.focus();
  }

  codeInput.addEventListener("input", () => {
    codeInput.value = codeInput.value.replace(/\D/g, "").slice(0, 6);
    fieldError(codeInput, "");
  });

  resendCodeButton.addEventListener("click", async () => {
    const purpose = pendingPassword ? "password" : "profile";
    if (await sendConfirmationCode(purpose, resendCodeButton)) { codeInput.value = ""; codeInput.focus(); }
  });

  codeForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!pendingProfile && !pendingPassword) return;
    const code = codeInput.value.trim();
    if (code.length !== 6) {
      fieldError(codeInput, "Enter the 6-digit code.");
      codeInput.focus();
      return;
    }
    if (pendingPassword) {
      const { current, password } = pendingPassword;
      const submit = $("#profile-code-submit");
      submit.disabled = true;
      try {
        await auth.changePassword(current, password, code);
      } catch (error) {
        if (error.status === 400 && /current password/i.test(error.message)) {
          codeDialog.close();
          fieldError(currentPassword, error.message);
          currentPassword.focus();
        } else if (error.status === 400) {
          fieldError(codeInput, error.message);
          codeInput.focus();
        } else {
          reportError(error);
        }
        return;
      } finally {
        submit.disabled = false;
      }

      pendingPassword = null;
      codeDialog.close();
      passwordForm.reset();
      toast("Password changed. Use it the next time you sign in.", 4000);
      return;
    }

    const { name, email, emailChanged } = pendingProfile;
    const submit = $("#profile-code-submit");
    submit.disabled = true;
    try {
      await auth.updateProfile({ name, email, code });
    } catch (error) {
      if (error.status === 409) {
        codeDialog.close();
        fieldError(emailInput, error.message);
        emailInput.focus();
      } else if (error.status === 400) {
        fieldError(codeInput, error.message);
        codeInput.focus();
      } else {
        reportError(error);
      }
      return;
    } finally {
      submit.disabled = false;
    }

    pendingProfile = null;
    codeDialog.close();
    $$("[data-user-email]").forEach((el) => { el.textContent = email; });
    $$("[data-user-initial]").forEach((el) => { el.textContent = email.charAt(0).toUpperCase(); });
    toast(emailChanged ? `Saved. Sign in with ${email} from now on.` : "Personal details saved.", emailChanged ? 5000 : 2600);
  });

  /* ---------- Change password ---------- */

  const passwordForm = $("#password-form");
  const currentPassword = $("#current-password");
  const newPassword = $("#new-password");
  const confirmPassword = $("#confirm-password");

  passwordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    [currentPassword, newPassword, confirmPassword].forEach((input) => fieldError(input, ""));

    if (!currentPassword.value) fieldError(currentPassword, "Enter your current password.");

    if (newPassword.value.length < 8) fieldError(newPassword, "Use at least 8 characters.");
    else if (newPassword.value === currentPassword.value) fieldError(newPassword, "Choose a different password from the current one.");

    if (confirmPassword.value !== newPassword.value) fieldError(confirmPassword, "Passwords don't match.");

    if (focusFirstInvalid(passwordForm)) return;

    pendingProfile = null;
    pendingPassword = { current: currentPassword.value, password: newPassword.value };
    const sendButton = event.submitter || $("button[type='submit']", passwordForm);
    if (await sendConfirmationCode("password", sendButton)) openCodeDialog("password");
  });

  /* ---------- Available to everyone ---------- */

  /* ---------- Full database backup ---------- */

  let lastBackupName = "";

  const backupButton = $("#download-backup");
  if (backupButton && !isAdmin && !auth.session()?.access.databaseBackup) {
    backupButton.closest(".setting").hidden = true;
  }
  if (backupButton) backupButton.addEventListener("click", async () => {
    if (!await askConfirm({
      title: "Create a database backup?",
      message: "This may take a moment, but users can continue working. The SQL file contains all database records; store it securely.",
      confirmText: "Create backup",
    })) return;

    backupButton.disabled = true;
    try {
      const fallbackName = `colorways-backup-${today()}.sql`;
      const canChooseLocation = typeof window.showSaveFilePicker === "function";
      lastBackupName = await api.download("GET", "/backup", undefined, fallbackName, true);
      const locationMessage = canChooseLocation
        ? `Backup saved as ${lastBackupName}.`
        : `Your browser downloaded ${lastBackupName} to its default Downloads folder.`;
      toast(`${locationMessage} No restart is required; users can keep working.`, 5000);
    } catch (error) {
      if (error.name === "AbortError") return;
      reportError(error);
    } finally {
      backupButton.disabled = false;
    }
  });

  /* ---------- Send backup to owner (Gmail draft) ---------- */

  const draftButton = $("#open-draft");
  if (draftButton) draftButton.addEventListener("click", () => {
    const me = auth.profile();
    const file = lastBackupName || `colorways-backup-${today()}.sql`;
    const subject = `Colorways backup - ${today()}`;
    const body = [
      "Hello,",
      "",
      `Please find the latest Colorways Quotation System backup attached (${file}).`,
      "",
      "Thank you,",
      me.name || me.email,
    ].join("\n");

    const url = "https://mail.google.com/mail/?view=cm&fs=1" +
      `&to=${encodeURIComponent(OWNER_EMAIL)}` +
      `&su=${encodeURIComponent(subject)}` +
      `&body=${encodeURIComponent(body)}`;

    // A real link click (rather than window.open) isn't treated as a popup by browsers.
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    document.body.append(link);
    link.click();
    link.remove();

    api.post("/logs", { activity: "Opened Backup Email Draft" }).catch(() => {});
    toast("Gmail draft opened. Attach your backup before sending.", 4000);
  });

  /* ---------- Quotation terms (administrator only) ---------- */

  function initTermsEditor() {
    const termsDialog = $("#terms-dialog");
    const termsForm = $("#terms-form");
    const termsText = $("#terms-text");

    $("#open-terms").addEventListener("click", async () => {
      if (!requireAdmin()) return;
      let saved;
      try {
        saved = await api.get("/settings/terms");
      } catch (error) {
        reportError(error);
        return;
      }
      termsText.value = saved.terms.join("\n");
      fieldError(termsText, "");
      termsDialog.showModal();
      termsText.focus();
    });

    termsText.addEventListener("input", () => fieldError(termsText, ""));

    termsForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!requireAdmin()) return;
      const text = termsText.value.trim();
      if (!text) {
        fieldError(termsText, "Enter at least one term.");
        termsText.focus();
        return;
      }
      try {
        await api.put("/settings/terms", { text });
      } catch (error) {
        reportError(error);
        return;
      }
      termsDialog.close();
      toast("Terms and conditions updated.");
    });
  }

  if (isAdmin) initTermsEditor();

  /* ---------- PDF footer (administrator only) ---------- */

  function initFooterEditor() {
    const footerDialog = $("#footer-dialog");
    const footerForm = $("#footer-form");
    const footerText = $("#footer-text");
    const footerAlign = $("#footer-align");
    const footerPages = $("#footer-pages");
    const footerPreview = $("#footer-preview");
    const ALIGNMENTS = ["left", "center", "right"];

    const normaliseFooter = (saved) => ({
      text: String((saved && saved.text) ?? "").slice(0, 300),
      align: ALIGNMENTS.includes(saved && saved.align) ? saved.align : "center",
      pageNumbers: !saved || saved.pageNumbers !== false,
    });

    function renderPreview() {
      const text = footerText.value.trim();
      footerPreview.style.textAlign = footerAlign.value;
      footerPreview.replaceChildren();

      const line = document.createElement("p");
      line.textContent = text || "Your footer text appears here.";
      if (!text) line.className = "is-placeholder";
      footerPreview.append(line);

      if (footerPages.checked) {
        const page = document.createElement("p");
        page.className = "footer-preview__page";
        page.textContent = "Page 1 of 1";
        footerPreview.append(page);
      }
    }

    $("#open-footer").addEventListener("click", async () => {
      if (!requireAdmin()) return;
      let saved;
      try {
        saved = normaliseFooter((await api.get("/settings/footer")).footer);
      } catch (error) {
        reportError(error);
        return;
      }
      footerText.value = saved.text;
      footerAlign.value = saved.align;
      footerPages.checked = saved.pageNumbers;
      renderPreview();
      footerDialog.showModal();
      footerText.focus();
    });

    [footerText, footerAlign, footerPages].forEach((control) => {
      control.addEventListener("input", renderPreview);
      control.addEventListener("change", renderPreview);
    });

    footerForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!requireAdmin()) return;
      try {
        await api.put("/settings/footer", {
          text: footerText.value.trim(),
          align: footerAlign.value,
          pageNumbers: footerPages.checked,
        });
      } catch (error) {
        reportError(error);
        return;
      }
      footerDialog.close();
      toast("Footer updated.");
    });
  }

  if (isAdmin) initFooterEditor();

  /* ---------- Session timeout (administrator only) ---------- */

  function initTimeout() {
    const form = $("#timeout-form");
    const input = $("#timeout-minutes");
    if (!form) return;
    input.value = String(auth.sessionTimeout());
    api.get("/settings/session").then((data) => { input.value = String(data.sessionTimeout); }).catch(() => {});

    form.addEventListener("input", () => fieldError(input, ""));
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!requireAdmin()) return;
      fieldError(input, "");
      const minutes = Number(input.value);
      if (input.value.trim() === "" || !Number.isInteger(minutes) || minutes < 0 || minutes > 720) {
        fieldError(input, "Enter whole minutes from 1 to 720, or 0 to turn it off.");
        input.focus();
        return;
      }
      try {
        const saved = await api.put("/settings/session", { sessionTimeout: minutes });
        auth.setSessionTimeout(saved.sessionTimeout);
        toast(saved.sessionTimeout ? `Idle sign-out set to ${saved.sessionTimeout} minute${saved.sessionTimeout === 1 ? "" : "s"}.` : "Idle sign-out turned off.");
      } catch (error) {
        reportError(error);
      }
    });
  }
  if (isAdmin) initTimeout();

  /* ---------- Email sign-in verification (administrator only) ---------- */

  function initLoginSecurity() {
    const toggle = $("#login-security-toggle");
    if (!toggle) return;
    let saving = false;
    api.get("/settings/security").then((data) => {
      toggle.setAttribute("aria-checked", String(Boolean(data.emailLoginOtp)));
    }).catch(reportError);

    toggle.addEventListener("click", async () => {
      if (!requireAdmin() || saving) return;
      const enabled = toggle.getAttribute("aria-checked") !== "true";
      saving = true;
      toggle.disabled = true;
      try {
        const saved = await api.put("/settings/security", { emailLoginOtp: enabled });
        toggle.setAttribute("aria-checked", String(saved.emailLoginOtp));
        toast(saved.emailLoginOtp ? "Email sign-in verification enabled." : "Email sign-in verification disabled.");
      } catch (error) {
        reportError(error);
      } finally {
        saving = false;
        toggle.disabled = false;
      }
    });
  }
  if (isAdmin) initLoginSecurity();

  /* ---------- Dark mode ---------- */

  const darkToggle = $("#dark-toggle");

  function syncSwitch() {
    darkToggle.setAttribute("aria-checked", String(theme.get() === "dark"));
  }

  darkToggle.addEventListener("click", () => {
    theme.set(theme.get() === "dark" ? "light" : "dark");
  });

  window.addEventListener("colorways:theme", syncSwitch);
  syncSwitch();
})();
