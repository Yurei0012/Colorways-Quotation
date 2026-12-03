/* First sign-in with a temporary password: the person must choose their own before using the system. */
(() => {
  "use strict";

  const auth = window.ColorwaysAuth;
  const $ = (sel) => document.querySelector(sel);
  const form = $("#change-form");
  const message = $("#form-message");
  const fields = { current: $("#current-password"), next: $("#new-password"), confirm: $("#confirm-password") };

  function setError(input, text) {
    const error = input.closest(".field").querySelector(".field__error");
    if (text) { input.setAttribute("aria-invalid", "true"); error.textContent = text; error.hidden = false; }
    else { input.removeAttribute("aria-invalid"); error.textContent = ""; error.hidden = true; }
  }

  form.addEventListener("input", (event) => { if (event.target.matches("[aria-invalid]")) setError(event.target, ""); });
  $("#cancel").addEventListener("click", () => auth.signOut());

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    Object.values(fields).forEach((input) => setError(input, ""));
    message.hidden = true;
    if (!fields.current.value) setError(fields.current, "Enter the temporary password from your e-mail.");
    if (fields.next.value.length < 8) setError(fields.next, "Use at least 8 characters.");
    else if (fields.next.value === fields.current.value) setError(fields.next, "Choose a different password from the temporary one.");
    else if (!/\p{Lu}/u.test(fields.next.value)) setError(fields.next, "Include at least one uppercase letter.");
    else if (!/\p{Nd}/u.test(fields.next.value)) setError(fields.next, "Include at least one number.");
    else if (!/[\p{P}\p{S}]/u.test(fields.next.value)) setError(fields.next, "Include at least one special symbol.");
    if (fields.confirm.value !== fields.next.value) setError(fields.confirm, "Passwords don't match.");
    const bad = form.querySelector("[aria-invalid='true']");
    if (bad) { bad.focus(); return; }

    $("#save").disabled = true;
    try {
      await auth.changePassword(fields.current.value, fields.next.value);
      const user = await auth.refresh();
      message.textContent = "Password saved. Redirecting…";
      message.className = "message message--success";
      message.hidden = false;
      window.location.href = auth.homeFor(user);
    } catch (error) {
      $("#save").disabled = false;
      if (error.status === 400 && /current password/i.test(error.message)) setError(fields.current, "That isn't the temporary password.");
      else { message.textContent = error.message; message.className = "message message--error"; message.hidden = false; }
    }
  });
})();