const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = fs.readFileSync(path.join(__dirname, "..", "server-redirect.js"), "utf8");

function redirectFor(href) {
  const url = new URL(href);
  const location = {
    href: url.href,
    hostname: url.hostname,
    port: url.port,
    replace: (url) => { location.redirectedTo = url; },
  };
  vm.runInNewContext(script, { window: { location }, URL });
  return location.redirectedTo;
}

test("forwards local Live Server requests to Flask", () => {
  assert.equal(
    redirectFor("http://127.0.0.1:5500/html/index.html?from=live-server#login"),
    "http://127.0.0.1:5000/index.html",
  );
});

test("does not redirect a hosted page", () => {
  assert.equal(redirectFor("https://colorways.example/index.html"), undefined);
});
