const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const htmlDir = path.join(__dirname, "..", "..", "html");
const pages = fs.readdirSync(htmlDir).filter((file) => file.endsWith(".html"));

test("every page uses the refreshed role-aware sidebar script", () => {
  const pagesUsingSidebar = pages.filter((file) =>
    fs.readFileSync(path.join(htmlDir, file), "utf8").includes("../js/app.js"));

  assert.ok(pagesUsingSidebar.length > 0, "workspace pages should load the shared sidebar script");
  for (const page of pagesUsingSidebar) {
    const html = fs.readFileSync(path.join(htmlDir, page), "utf8");
    assert.match(html, /\.\.\/js\/app\.js\?v=employee-nav-1/, `${page} should load the latest role-aware sidebar`);
  }
});
