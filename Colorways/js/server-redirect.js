(() => {
  "use strict";

  const { location } = window;
  const localHosts = ["localhost", "127.0.0.1", "::1", "[::1]"];
  if (location.port !== "5500" || !localHosts.includes(location.hostname)) return;

  const backendUrl = new URL(location.href);
  backendUrl.port = "5000";
  backendUrl.pathname = "/index.html";
  backendUrl.search = "";
  backendUrl.hash = "";
  location.replace(backendUrl.href);
})();
