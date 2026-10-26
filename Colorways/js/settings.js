/* Settings page — personal details, password, backups, PDF footer, dark mode. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return; // app.js bailed out because nobody is signed in
  const { $, $$, api, reportError, toast, fieldError, isAdmin } = app;
  const auth = window.ColorwaysAuth;
  const theme = window.ColorwaysTheme;

  // Everything on this page is open to every signed-in user except the backup, the e-mail draft and the PDF
  // footer, which are administrator-only (the server enforces it too): for an employee its markup is removed from the
  // page (the elements marked data-admin-only) and its handlers are never attached.
  if (!isAdmin) {
    $$("[data-admin-only]").forEach((el) => el.remove());
  }

  /* ---------- Configuration ---------- */

  // Who the "Send back up to owner" draft is addressed to. Change this to the
  // workspace owner's real address.
  const OWNER_EMAIL = "imabnome@gmail.com";

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  /* ---------- Helpers ---------- */

  const pad = (n) => String(n).padStart(2, "0");
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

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

    try {
      await auth.updateProfile({ name, email });
    } catch (error) {
      if (error.status === 409) fieldError(emailInput, error.message);
      else reportError(error);
      return;
    }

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

    try {
      await auth.changePassword(currentPassword.value, newPassword.value);
    } catch (error) {
      if (error.status === 400 && /current password/i.test(error.message)) {
        fieldError(currentPassword, error.message);
        currentPassword.focus();
      } else {
        reportError(error);
      }
      return;
    }

    passwordForm.reset();
    toast("Password changed. Use it the next time you sign in.", 4000);
  });

  /* ---------- Available to everyone ---------- */

  /* ---------- Database backup (JSON download) ---------- */

  let lastBackupName = "";

  function downloadFile(filename, text, type) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const backupButton = $("#download-backup");
  if (backupButton) backupButton.addEventListener("click", async () => {
    let payload;
    try {
      payload = await api.get("/backup");
    } catch (error) {
      reportError(error);
      return;
    }
    const filename = `colorways-backup-${today()}.json`;
    downloadFile(filename, JSON.stringify(payload, null, 2), "application/json");
    lastBackupName = filename;

    const { quotations, products } = payload;
    if (!quotations.length && !products.length) {
      toast("Backup downloaded, but it's empty: no quotations or products are saved yet.", 5500);
    } else {
      toast(`Backup downloaded: ${plural(quotations.length, "quotation")}, ${plural(products.length, "product")}.`, 4000);
    }
  });

  /* ---------- Send backup to owner (Gmail draft) ---------- */

  const draftButton = $("#open-draft");
  if (draftButton) draftButton.addEventListener("click", () => {
    const me = auth.profile();
    const file = lastBackupName || `colorways-backup-${today()}.json`;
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
        await api.put("/settings/footer", { text: footerText.value.trim(), align: footerAlign.value, pageNumbers: footerPages.checked });
      } catch (error) {
        reportError(error);
        return;
      }
      footerDialog.close();
      toast("Footer updated.");
    });
  } // end initFooterEditor

  if (isAdmin) initFooterEditor();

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
