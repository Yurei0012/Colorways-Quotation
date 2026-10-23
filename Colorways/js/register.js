/* Register page — adds an employee, then returns to the Employees list. */
(async () => {
  "use strict";

  if (!(await window.ColorwaysBackend.ready)) return;

  const app = window.Colorways;
  if (!app) return; // app.js bailed out because nobody is signed in
  const { $, $$, store, flash, accessMenu } = app;

  const form = $("#register-form");
  const email = $("#email");
  const name = $("#name");
  const password = $("#password");
  const confirmPassword = $("#confirm-password");
  const submit = $("#register");
  const message = $("#form-message");

  // Workspace access is the same "Edit Access" dropdown the Employees table uses. Nothing is
  // ticked to start with, so an account stays restricted (it can't sign in) until the admin ticks
  // at least one workspace.
  const accessHost = $("#access");
  accessHost.innerHTML = accessMenu.html({}, {
    id: "access-menu",
    hint: "No access selected. This account will be restricted and can't sign in.",
  });
  accessMenu.bind(accessHost);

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

  /* ---------- Validation ---------- */

  function fieldError(input, text) {
    const error = input.closest(".field").querySelector(".field__error");
    if (text) {
      input.setAttribute("aria-invalid", "true");
      error.textContent = text;
      error.hidden = false;
    } else {
      input.removeAttribute("aria-invalid");
      error.textContent = "";
      error.hidden = true;
    }
  }

  form.addEventListener("input", (event) => {
    if (event.target.matches("[aria-invalid]")) fieldError(event.target, "");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    [email, name, password, confirmPassword].forEach((input) => fieldError(input, ""));
    message.hidden = true;

    const emailValue = email.value.trim();
    const nameValue = name.value.trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue)) {
      fieldError(email, "Enter a valid email address.");
    } else if (
      window.ColorwaysAuth.emailTaken(emailValue) ||
      store.employees.some((e) => e.email.toLowerCase() === emailValue.toLowerCase())
    ) {
      fieldError(email, "That email already has an account.");
    }
    if (!nameValue) fieldError(name, "Enter the employee's name.");
    if (password.value.length < 8) fieldError(password, "Use at least 8 characters.");
    if (confirmPassword.value !== password.value) fieldError(confirmPassword, "Passwords don't match.");

    const firstInvalid = $("[aria-invalid='true']", form);
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }

    const access = accessMenu.read($("[data-access-menu]", accessHost));
    const restricted = !Object.values(access).some(Boolean);

    store.employees.push({
      id: store.newId("e"),
      name: nameValue,
      email: emailValue,
      password: password.value,
      access,
    });
    store.saveEmployees();
    store.addLog({
      activity: "Added Employee",
      module: "Administration",
      detail: `Created an account for ${nameValue} (${emailValue}).`,
    });

    submit.disabled = true;
    try {
      await window.ColorwaysBackend.flush();
    } catch (error) {
      submit.disabled = false;
      message.textContent = error.message || "The employee could not be saved to the database.";
      message.hidden = false;
      return;
    }
    flash(restricted
      ? `${nameValue} was added, but no access was selected, so the account is restricted.`
      : `${nameValue} was added.`);
    window.location.href = "employees.html";
  });

  email.focus();
})();
