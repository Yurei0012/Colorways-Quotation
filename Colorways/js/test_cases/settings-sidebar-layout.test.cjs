const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const cssPath = path.join(__dirname, "..", "..", "css", "app.css");
const css = fs.readFileSync(cssPath, "utf8");

test("Settings, Saved Quotations, Clients, and Employees content shift with the expanding sidebar", () => {
  for (const page of ["settings", "saved", "clients", "employees"]) {
    assert.match(css, new RegExp(`body\\[data-page="${page}"\\]\\s+\\.sidebar:hover\\s*~\\s*\\.shell`));
    assert.match(css, new RegExp(`body\\[data-page="${page}"\\]\\s+\\.sidebar:has\\(:focus-visible\\)\\s*~\\s*\\.shell`));
  }
  assert.match(css, /margin-left:\s*var\(--sidebar-expanded\)/);
});
