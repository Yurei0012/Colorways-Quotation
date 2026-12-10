/* Accessible show / hide controls for password fields. */
(() => {
  "use strict";

  document.querySelectorAll("[data-toggle-password]").forEach((button) => {
    const input = document.getElementById(button.dataset.togglePassword);
    if (!input) return;
    button.title = button.getAttribute("aria-label");

    button.addEventListener("click", () => {
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      button.classList.toggle("is-revealed", reveal);
      button.setAttribute("aria-pressed", String(reveal));
      button.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
      button.title = button.getAttribute("aria-label");
    });
  });
})();
