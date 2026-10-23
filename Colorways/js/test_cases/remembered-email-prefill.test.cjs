const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = fs.readFileSync(path.join(__dirname, "..", "script.js"), "utf8");

function createLoginPage(savedValues = {}) {
  const values = new Map(Object.entries(savedValues));
  const listeners = {};
  const account = { value: "", focus() {}, select() {} };
  const password = { value: "password", focus() {}, select() {} };
  const rememberListeners = {};
  const rememberMe = {
    checked: false,
    addEventListener: (name, callback) => { rememberListeners[name] = callback; },
  };
  const message = { hidden: true, textContent: "", className: "" };
  const label = { textContent: "Sign In" };
  const submit = { dataset: {}, disabled: false, querySelector: () => label };
  const form = {
    addEventListener: (name, callback) => { listeners[name] = callback; },
    querySelectorAll: () => [],
    querySelector: () => null,
  };
  const elements = {
    "#login-form": form,
    "#account": account,
    "#password": password,
    "#remember-me": rememberMe,
    "#form-message": message,
    "#sign-in": submit,
    "#forgot-form": null,
  };
  const document = {
    querySelector: (selector) => elements[selector] || null,
    querySelectorAll: (selector) => selector === "form" ? [form] : [],
  };
  const storage = {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
  const window = {
    location: { href: "" },
    ColorwaysAuth: {
      takeNotice: () => "",
      start: () => true,
      homeFor: () => "inventory.html",
      RESTRICTED_MESSAGE: "Account restricted",
    },
  };
  const fetch = async (_url, options) => ({
    ok: true,
    json: async () => ({
      user: { id: "user-id", role: "employee", access: { inventory: true } },
      received: JSON.parse(options.body),
    }),
  });

  vm.runInNewContext(script, { document, window, localStorage: storage, fetch, console });
  return { account, rememberMe, rememberListeners, listeners, storage };
}

test("loads the previously remembered email into the login field", () => {
  const page = createLoginPage({ "colorways.account": "person@gmail.com" });

  assert.equal(page.account.value, "person@gmail.com");
  assert.equal(page.rememberMe.checked, true);
});

test("removes the remembered email when Remember me is unchecked", () => {
  const page = createLoginPage({ "colorways.account": "old@gmail.com" });
  page.rememberMe.checked = false;
  if (page.rememberListeners.change) page.rememberListeners.change();

  assert.equal(page.storage.getItem("colorways.account"), null);
});

test("saves the email after a successful login when Remember me is checked", async () => {
  const page = createLoginPage();
  page.account.value = "person@gmail.com";
  page.rememberMe.checked = true;

  await page.listeners.submit({ preventDefault() {} });

  assert.equal(page.storage.getItem("colorways.account"), "person@gmail.com");
});
