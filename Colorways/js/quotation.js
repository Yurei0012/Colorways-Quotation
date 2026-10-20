/* Quotation page — select items, add them to the Quotation Items Table, pick a client,
   use presets, preview, then save and print a quotation laid out like the Colorways PDF.
   Items live in store.products, quotations in store.quotations, presets in colorways.presets. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return; // app.js bailed out because nobody is signed in
  const { $, icon, escapeHtml: esc, toast, fieldError, store } = app;
  const auth = window.ColorwaysAuth;

  /* ---------- Settings you may want to change ---------- */

  const ADMIN_CODE_DEFAULT = "1234";          // the code asked for when Edit is clicked (or set localStorage "colorways.adminCode")
  const OWNER_EMAIL = "imabnome@gmail.com";   // "Request Authorization" opens a Gmail draft to this address
  const AUTH_MINUTES = 5;                     // how long one correct code keeps editing unlocked
  const QUOTE = {
    company: "COLORWAYS OFFICE AND SCHOOL SUPPLIES",
    address: "0521 Arnaldo Highway, Brgy. Santiago, General Trias City, Cavite",
    phones: "(046) 4873741 / 09660042202",
    subject: "QUOTATION FOR REQUESTED ITEMS",
    validDays: 30,
    terms: [
      "Prices quoted herein are valid for thirty (30) days from the date of this quotation unless otherwise stated.",
      "Delivery lead time is 1-3 days depending on order volume, and may take up to 7 days for bulk orders.",
    ],
    signer: "RYUJI S. FLORENDO",
    signature: "../Images/signature.png",     // optional picture of the signature; skipped if the file isn't there
  };
  const BASE_UOM = ["Piece", "Ream", "Pack", "Box"];

  const PRESETS_KEY = "colorways.presets";
  const FOOTER_KEY = "colorways.pdfFooter";
  const money = (n) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(n || 0);
  const plain = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2 });
  const fixed = new Intl.NumberFormat("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const P = (n) => `P${fixed.format(n || 0)}`;

  const t = (v) => String(v ?? "").trim();
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const pad = (n) => String(n).padStart(2, "0");
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const niceDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const prod = (id) => store.products.find((p) => p.id === id);
  const label = (p) => t(p.name) + (t(p.description) ? ` ${t(p.description)}` : "");

  /* ---------- Five test items (added once, only if the catalog is empty) ---------- */

  try {
    if (!localStorage.getItem("colorways.quotationSeeded") && !store.products.length) {
      [["Bond Paper", "A4 Ream", "Ream", "HardCopy", 189, 180], ["Colored File Divider", "A4 / A-Z / 1-31", "Piece", "Sterling", 370, 350],
       ["Brown Expandable Envelope", "Long", "Piece", "Best Buy", 25, 22], ["Sticky Notes", "Sign Here", "Piece", "Post-it", 50, 45],
       ["Sticky Notes", "5 colors SH-3310", "Piece", "Post-it", 30, 27]]
        .forEach(([name, description, uom, brand, price, wholesale]) => store.products.push({ id: store.newId("p"), name, description, uom, brand, price, wholesale, image: "" }));
      store.saveProducts();
      localStorage.setItem(PRESETS_KEY, JSON.stringify([{ id: store.newId("r"), productId: store.products[0].id, qty: 5 }, { id: store.newId("r"), productId: store.products[1].id, qty: 50 }]));
      localStorage.setItem("colorways.quotationSeeded", "1");
    }
  } catch (_) { /* storage unavailable */ }

  const state = { q: "", uom: "", brand: "", page: 1, per: 10, picks: new Set(), cart: new Map(), rowSel: new Set(), client: "", wholesale: false };
  const els = { items: $("#items"), info: $("#info"), pager: $("#pager"), per: $("#per"), cart: $("#cart-rows"), due: $("#due"), uom: $("#f-uom"), brand: $("#f-brand"), clientSel: $("#client-select"), clientLabel: $("#client-label") };
  let onConfirm = null;

  const priceOf = (p) => (state.wholesale && num(p.wholesale) > 0 ? num(p.wholesale) : num(p.price));
  const getClient = () => store.clients.find((c) => c.id === state.client);
  const cartRows = () => {
    const rows = [];
    state.cart.forEach((qty, id) => { const p = prod(id); if (p) rows.push({ p, qty, price: priceOf(p), amount: r2(qty * priceOf(p)) }); });
    return rows;
  };
  const total = () => r2(cartRows().reduce((s, r) => s + r.amount, 0));

  function nextNumber() {
    const year = new Date().getFullYear();
    const used = store.quotations.map((q) => String(q.number || "")).filter((n) => n.startsWith(`Q-${year}-`)).map((n) => Number(n.split("-")[2]) || 0);
    return `Q-${year}-${String((used.length ? Math.max(...used) : 0) + 1).padStart(4, "0")}`;
  }

  function ask(title, text, yes) {
    $("#confirm-title").textContent = title;
    $("#confirm-text").textContent = text;
    onConfirm = yes;
    $("#confirm-dialog").showModal();
  }
  $("#confirm-yes").addEventListener("click", () => { $("#confirm-dialog").close(); const run = onConfirm; onConfirm = null; if (run) run(); });

  /* ---------- Authorization (Edit on an item) ---------- */

  let authUntil = 0;
  let afterAuth = null;
  const adminCode = () => { try { return localStorage.getItem("colorways.adminCode") || ADMIN_CODE_DEFAULT; } catch (_) { return ADMIN_CODE_DEFAULT; } };

  function authorize(next) {
    if (Date.now() < authUntil) return next();
    afterAuth = next;
    $("#auth-code").value = "";
    fieldError($("#auth-code"), "");
    $("#auth-dialog").showModal();
    $("#auth-code").focus();
  }

  $("#auth-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("#auth-code");
    if (input.value !== adminCode()) { fieldError(input, "That code isn't right."); input.select(); return; }
    authUntil = Date.now() + AUTH_MINUTES * 60000;
    $("#auth-dialog").close();
    const run = afterAuth; afterAuth = null;
    if (run) run();
  });
  $("#auth-code").addEventListener("input", (e) => fieldError(e.target, ""));

  $("#auth-request").addEventListener("click", () => {
    const me = auth.profile();
    const url = "https://mail.google.com/mail/?view=cm&fs=1" + `&to=${encodeURIComponent(OWNER_EMAIL)}` +
      `&su=${encodeURIComponent("Colorways - request for admin code")}` +
      `&body=${encodeURIComponent(`Hello,\n\nI need authorization to edit items in the Quotation module.\n\nThank you,\n${me.name || me.email}`)}`;
    const link = document.createElement("a");
    link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer";
    document.body.append(link); link.click(); link.remove();
    store.addLog({ activity: "Requested Authorization", module: "Quotations", detail: "Asked the owner for the admin code to edit items." });
    toast("Gmail draft opened. Send it to request the admin code.", 4000);
  });

  /* ---------- Item grid ---------- */

  const uomValues = () => [...new Set([...BASE_UOM, ...store.products.map((p) => t(p.uom)).filter(Boolean)])];
  const brandValues = () => [...new Set(store.products.map((p) => t(p.brand)).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  function renderFilters() {
    [["uom", els.uom, "All UOM", uomValues()], ["brand", els.brand, "All brands", brandValues()]].forEach(([key, el, all, list]) => {
      if (state[key] && !list.includes(state[key])) state[key] = "";
      el.innerHTML = `<option value="">${all}</option>` + list.map((v) => `<option value="${esc(v)}"${v === state[key] ? " selected" : ""}>${esc(v)}</option>`).join("");
    });
    $("#uom-list").innerHTML = uomValues().map((v) => `<option value="${esc(v)}">`).join("");
    $("#brand-list").innerHTML = brandValues().map((v) => `<option value="${esc(v)}">`).join("");
  }

  function filtered() {
    const q = state.q.trim().toLowerCase();
    return store.products.filter((p) => (!state.uom || t(p.uom) === state.uom) && (!state.brand || t(p.brand) === state.brand) &&
      (!q || [p.name, p.description, p.brand, p.uom].map(t).join(" ").toLowerCase().includes(q)));
  }

  function cardHtml(p) {
    const on = state.picks.has(p.id);
    return `
      <div class="pcard${on ? " is-picked" : ""}" data-id="${esc(p.id)}">
        <input type="checkbox" data-pick aria-label="Select ${esc(label(p))}"${on ? " checked" : ""}>
        <div class="pcard__img">${p.image ? `<img src="${esc(p.image)}" alt="">` : icon("image", 24)}</div>
        <div class="pcard__body">
          <div class="pcard__name" title="${esc(p.name)}">${esc(p.name)}</div>
          <div class="pcard__meta">${esc(t(p.description)) || "&nbsp;"}</div>
          <div class="pcard__meta">${esc(t(p.uom))}</div>
          <div class="pcard__price">P${plain.format(priceOf(p))}</div>
        </div>
        <button class="text-btn" type="button" data-edit aria-label="Edit ${esc(label(p))}">${icon("pencil", 12)} Edit</button>
      </div>`;
  }

  function renderItems() {
    const all = filtered();
    const pages = Math.max(1, Math.ceil(all.length / state.per));
    state.page = Math.min(state.page, pages);
    const start = (state.page - 1) * state.per;
    const slice = all.slice(start, start + state.per);
    els.items.innerHTML = slice.length
      ? slice.map(cardHtml).join("") + (slice.length % 2 ? '<div class="pcard" style="cursor:default"></div>' : "")
      : `<p class="qt-empty">${store.products.length ? "No items match your search." : "No items yet."}</p>`;
    els.info.textContent = `${all.length ? `Showing ${start + 1}–${start + slice.length} of ${all.length} items` : "No items"} · Prices in ₱ per unit, excluding tax`;
    const from = Math.max(1, Math.min(state.page - 2, pages - 4));
    const to = Math.min(pages, from + 4);
    let html = `<button class="pg" type="button" data-go="${state.page - 1}" aria-label="Previous page"${state.page === 1 ? " disabled" : ""}>‹</button>`;
    for (let n = from; n <= to; n += 1) html += `<button class="pg${n === state.page ? " is-on" : ""}" type="button" data-go="${n}"${n === state.page ? ' aria-current="page"' : ""}>${n}</button>`;
    els.pager.innerHTML = html + `<button class="pg" type="button" data-go="${state.page + 1}" aria-label="Next page"${state.page === pages ? " disabled" : ""}>›</button>`;
  }

  $("#search").addEventListener("input", (e) => { state.q = e.target.value; state.page = 1; renderItems(); });
  els.uom.addEventListener("change", () => { state.uom = els.uom.value; state.page = 1; renderItems(); });
  els.brand.addEventListener("change", () => { state.brand = els.brand.value; state.page = 1; renderItems(); });
  els.per.addEventListener("change", () => { state.per = Number(els.per.value) || 10; state.page = 1; renderItems(); });
  els.pager.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b && !b.disabled) { state.page = Number(b.dataset.go); renderItems(); } });
  $("#clear-filters").addEventListener("click", () => {
    Object.assign(state, { q: "", uom: "", brand: "", page: 1 });
    $("#search").value = "";
    renderFilters(); renderItems();
  });

  // Click anywhere on an item to select it (several can be selected); Edit asks for the admin code.
  els.items.addEventListener("click", (e) => {
    const card = e.target.closest(".pcard[data-id]");
    if (!card) return;
    if (e.target.closest("[data-edit]")) { const p = prod(card.dataset.id); if (p) authorize(() => openItem(p)); return; }
    if (!e.target.matches("[data-pick]")) card.querySelector("[data-pick]").click();
  });
  els.items.addEventListener("change", (e) => {
    const box = e.target.closest("[data-pick]");
    if (!box) return;
    const card = box.closest(".pcard");
    if (box.checked) state.picks.add(card.dataset.id); else state.picks.delete(card.dataset.id);
    card.classList.toggle("is-picked", box.checked);
  });

  /* ---------- Quotation Items Table ---------- */

  function renderCart() {
    const rows = cartRows();
    [...state.rowSel].forEach((id) => { if (!state.cart.has(id)) state.rowSel.delete(id); });
    els.cart.innerHTML = rows.length
      ? rows.map((r) => `
        <tr data-id="${esc(r.p.id)}"${state.rowSel.has(r.p.id) ? ' class="is-sel"' : ""}>
          <td><input type="checkbox" data-rowpick aria-label="Select ${esc(label(r.p))}"${state.rowSel.has(r.p.id) ? " checked" : ""}></td>
          <td><input class="input" type="number" min="1" step="1" value="${r.qty}" aria-label="Quantity for ${esc(label(r.p))}"></td>
          <td>${esc(t(r.p.uom))}</td><td>${esc(r.p.name)}${t(r.p.description) ? `<small>${esc(t(r.p.description))}</small>` : ""}</td>
          <td class="r">${plain.format(r.price)}</td><td class="r amt">${plain.format(r.amount)}</td>
        </tr>`).join("")
      : '<tr><td colspan="6" style="padding:36px 8px;text-align:center;color:var(--muted)">No items yet. Select items on the left, then press Add Item.</td></tr>';
    els.due.textContent = money(total());
  }

  $("#add-item").addEventListener("click", () => {
    const n = state.picks.size;
    if (!n) return toast("Click items in the grid to select them first.", 3200);
    state.picks.forEach((id) => state.cart.set(id, (state.cart.get(id) || 0) + 1));
    state.picks.clear();
    renderItems(); renderCart();
    toast(`${n} item${n === 1 ? "" : "s"} added to the quotation.`);
  });

  $("#delete-items").addEventListener("click", () => {
    const n = state.rowSel.size;
    if (!n) return toast("Tick the rows in the table that you want to delete.", 3200);
    state.rowSel.forEach((id) => state.cart.delete(id));
    state.rowSel.clear();
    renderCart();
    toast(`${n} item${n === 1 ? "" : "s"} removed from the quotation.`);
  });

  function resetTx() {
    state.cart.clear(); state.picks.clear(); state.rowSel.clear(); state.wholesale = false;
    $("#wholesale").checked = false;
    renderItems(); renderCart();
  }
  $("#reset-tx").addEventListener("click", () => { resetTx(); toast("Transaction reset."); });

  els.cart.addEventListener("change", (e) => {
    const box = e.target.closest("[data-rowpick]");
    if (!box) return;
    const row = box.closest("tr");
    if (box.checked) state.rowSel.add(row.dataset.id); else state.rowSel.delete(row.dataset.id);
    row.classList.toggle("is-sel", box.checked);
  });
  els.cart.addEventListener("input", (e) => {
    const input = e.target.closest("input.input");
    if (!input) return;
    const row = input.closest("tr");
    state.cart.set(row.dataset.id, Math.max(1, Math.floor(num(input.value)) || 1));
    row.querySelector(".amt").textContent = plain.format(cartRows().find((x) => x.p.id === row.dataset.id).amount);
    els.due.textContent = money(total());
  });
  $("#wholesale").addEventListener("change", (e) => { state.wholesale = e.target.checked; renderItems(); renderCart(); });

  /* ---------- Edit item (after authorization) ---------- */

  const itemF = { name: $("#i-name"), description: $("#i-desc"), uom: $("#i-uom"), brand: $("#i-brand"), price: $("#i-price"), wholesale: $("#i-wholesale") };
  let editingId = null, pendingImage;
  const showPhoto = (src) => { $("#i-preview").innerHTML = src ? `<img src="${esc(src)}" alt="">` : icon("image", 22); };

  function openItem(p) {
    editingId = p.id; pendingImage = undefined;
    Object.entries(itemF).forEach(([k, input]) => { input.value = t(p[k]); fieldError(input, ""); });
    showPhoto(p.image);
    $("#item-dialog").showModal();
    itemF.name.focus();
  }

  function shrink(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const k = Math.min(1, 200 / Math.max(img.width, img.height));
          const c = document.createElement("canvas");
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          const g = c.getContext("2d");
          g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL("image/jpeg", 0.8));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  $("#i-image").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { pendingImage = await shrink(file); showPhoto(pendingImage); } catch (_) { toast("That file couldn't be read as a picture.", 3500); }
    e.target.value = "";
  });
  $("#item-form").addEventListener("input", (e) => { if (e.target.matches("[aria-invalid]")) fieldError(e.target, ""); });
  $("#item-form").addEventListener("submit", (e) => {
    e.preventDefault();
    Object.values(itemF).forEach((i) => fieldError(i, ""));
    const v = Object.fromEntries(Object.entries(itemF).map(([k, i]) => [k, t(i.value)]));
    if (!v.name) fieldError(itemF.name, "Enter the item name.");
    if (!v.uom) fieldError(itemF.uom, "Enter a unit, e.g. Piece.");
    if (v.price === "" || num(v.price) < 0) fieldError(itemF.price, "Enter a price.");
    if (v.wholesale !== "" && num(v.wholesale) < 0) fieldError(itemF.wholesale, "Use a positive amount.");
    const bad = document.querySelector("#item-form [aria-invalid='true']");
    if (bad) return bad.focus();
    const p = prod(editingId);
    if (!p) return $("#item-dialog").close();
    Object.assign(p, { name: v.name, description: v.description, uom: v.uom, brand: v.brand, price: r2(v.price), wholesale: v.wholesale === "" ? 0 : r2(v.wholesale) });
    if (pendingImage !== undefined) p.image = pendingImage;
    store.saveProducts();
    store.addLog({ activity: "Edited Item Inventory", module: "Inventory", detail: `Updated the item ${label(p)}.` });
    $("#item-dialog").close();
    renderFilters(); renderItems(); renderCart();
    toast(`${p.name} was updated.`);
  });

  /* ---------- Clients (new / change) ---------- */

  const cf = { company: $("#c-company"), tin: $("#c-tin"), address: $("#c-address"), mobile: $("#c-mobile"), landline: $("#c-landline"),
    name: $("#c-name"), designation: $("#c-designation"), industry: $("#c-industry"), paymentTerms: $("#c-terms"), quotations: $("#c-count") };
  let clientMode = "new";

  function fillClient() {
    const c = clientMode === "edit" ? getClient() : null;
    Object.entries(cf).forEach(([k, input]) => { input.value = c ? t(c[k]) : k === "quotations" ? "0" : ""; fieldError(input, ""); });
    if (c && c.quotations === undefined) cf.quotations.value = "0";
  }

  function openClient(mode) {
    clientMode = mode;
    if (mode === "edit" && !getClient()) return toast("Choose a client first.", 3000);
    $("#client-submit span").textContent = mode === "edit" ? "Save" : "Add";
    fillClient();
    $("#client-dialog").showModal();
    cf.company.focus();
  }

  function renderClients() {
    const list = [...store.clients].sort((a, b) => t(a.company).localeCompare(t(b.company)));
    els.clientSel.innerHTML = '<option value="">Clients</option>' + list.map((c) => `<option value="${esc(c.id)}"${c.id === state.client ? " selected" : ""}>${esc(t(c.company) || t(c.name))}</option>`).join("");
    const c = getClient();
    els.clientLabel.textContent = c ? t(c.company) || t(c.name) : "None";
    $("#change-client").disabled = !c;
  }

  els.clientSel.addEventListener("change", () => { state.client = els.clientSel.value; renderClients(); });
  $("#new-client").addEventListener("click", () => openClient("new"));
  $("#change-client").addEventListener("click", () => openClient("edit"));
  $("#client-reset").addEventListener("click", fillClient);
  $("#client-form").addEventListener("input", (e) => { if (e.target.matches("[aria-invalid]")) fieldError(e.target, ""); });

  $("#client-form").addEventListener("submit", (e) => {
    e.preventDefault();
    Object.values(cf).forEach((i) => fieldError(i, ""));
    const v = Object.fromEntries(Object.entries(cf).map(([k, i]) => [k, t(i.value)]));
    if (!v.company) fieldError(cf.company, "Enter the company name.");
    if (!v.name) fieldError(cf.name, "Enter the contact person.");
    if (!v.address) fieldError(cf.address, "Enter an address.");
    if (!v.mobile) fieldError(cf.mobile, "Enter a mobile number.");
    else if (!/^[+\d][\d\s\-()]*$/.test(v.mobile) || v.mobile.replace(/\D/g, "").length < 7) fieldError(cf.mobile, "Use digits only, e.g. 0912-345-6789.");
    if (v.landline && !/^[+\d][\d\s\-()]*$/.test(v.landline)) fieldError(cf.landline, "Use digits only, e.g. (046) 487-3741.");
    if (v.quotations === "" || !Number.isInteger(num(v.quotations)) || num(v.quotations) < 0) fieldError(cf.quotations, "Use a whole number, 0 or more.");
    const key = (c) => `${t(c.name).toLowerCase()}|${t(c.company).toLowerCase()}`;
    const current = clientMode === "edit" ? getClient() : null;
    if (!document.querySelector("#client-form [aria-invalid='true']") && store.clients.some((c) => c !== current && key(c) === key(v))) fieldError(cf.company, "That client already exists.");
    const bad = document.querySelector("#client-form [aria-invalid='true']");
    if (bad) return bad.focus();

    v.quotations = num(v.quotations);
    if (current) Object.assign(current, v);
    else {
      let n = store.clients.length + 1;
      while (store.clients.some((c) => c.clientId === `C-${String(n).padStart(4, "0")}`)) n += 1;
      const created = { id: store.newId("c"), clientId: `C-${String(n).padStart(4, "0")}`, ...v, purchased: [] };
      store.clients.push(created);
      state.client = created.id;
    }
    store.saveClients();
    store.addLog({ activity: current ? "Edited Client" : "Added Client", module: "Clients", detail: `${current ? "Updated" : "Added"} the client ${v.name} (${v.company}).` });
    $("#client-dialog").close();
    renderClients();
    toast(`${v.company} was ${current ? "updated" : "added"}.`);
  });

  /* ---------- Presets ---------- */

  let presets = [];
  try { const v = JSON.parse(localStorage.getItem(PRESETS_KEY) || "[]"); if (Array.isArray(v)) presets = v; } catch (_) { /* none */ }
  const savePresets = () => { try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch (_) { toast("Couldn't save. Your browser may be blocking storage.", 4500); } };
  const pr = { sel: new Set(), q: "", editing: null };
  const presetText = (x) => { const p = prod(x.productId); return `${x.qty} ${p ? label(p) : ""}`.trim(); };

  function renderPresets() {
    if (presets.some((x) => !prod(x.productId))) { presets = presets.filter((x) => prod(x.productId)); savePresets(); }
    [...pr.sel].forEach((id) => { if (!presets.some((x) => x.id === id)) pr.sel.delete(id); });
    const q = pr.q.trim().toLowerCase();
    const shown = presets.filter((x) => !q || presetText(x).toLowerCase().includes(q));
    $("#pr-chips").innerHTML = shown.length
      ? shown.map((x) => { const on = pr.sel.has(x.id); return `<button class="chip" type="button" data-id="${esc(x.id)}" aria-pressed="${on}"><span>${esc(presetText(x))}</span>${on ? icon("check", 18) : ""}</button>`; }).join("")
      : `<p style="grid-column:1/-1;padding:24px 0;text-align:center;font-size:13px;color:var(--muted)">${presets.length ? "No presets match your search." : "No presets yet. Use Add Preset to create one."}</p>`;
    const picked = presets.filter((x) => pr.sel.has(x.id));
    $("#pr-panel").innerHTML = picked.length
      ? `<ul>${picked.map((x) => `<li>${esc(presetText(x))}</li>`).join("")}</ul>`
      : `${icon("list", 40)}<span>No items added yet.</span>`;
    $("#pr-edit").disabled = pr.sel.size !== 1;
    $("#pr-del").disabled = !pr.sel.size;
    $("#pr-apply").disabled = !pr.sel.size;
  }

  $("#open-preset").addEventListener("click", () => { pr.sel.clear(); pr.q = ""; $("#pr-search").value = ""; renderPresets(); $("#presets-dialog").showModal(); });
  $("#pr-search").addEventListener("input", (e) => { pr.q = e.target.value; renderPresets(); });
  $("#pr-chips").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    if (pr.sel.has(chip.dataset.id)) pr.sel.delete(chip.dataset.id); else pr.sel.add(chip.dataset.id);
    renderPresets();
  });

  function openPreset(existing) {
    if (!store.products.length) return toast("There are no items to make a preset from.", 3200);
    pr.editing = existing ? existing.id : null;
    $("#preset-title").textContent = existing ? "Edit preset" : "Add preset";
    $("#pf-item").innerHTML = store.products.map((p) => `<option value="${esc(p.id)}"${existing && existing.productId === p.id ? " selected" : ""}>${esc(label(p))} (${esc(t(p.uom))})</option>`).join("");
    $("#pf-qty").value = existing ? existing.qty : 1;
    fieldError($("#pf-qty"), "");
    $("#preset-dialog").showModal();
  }
  $("#pr-add").addEventListener("click", () => openPreset(null));
  $("#pr-edit").addEventListener("click", () => { const x = presets.find((y) => pr.sel.has(y.id)); if (x && pr.sel.size === 1) openPreset(x); });

  $("#preset-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const qty = Math.floor(num($("#pf-qty").value));
    if (qty < 1) return fieldError($("#pf-qty"), "Enter a quantity of 1 or more.");
    const productId = $("#pf-item").value;
    const existing = presets.find((x) => x.id === pr.editing);
    if (existing) Object.assign(existing, { productId, qty }); else presets.push({ id: store.newId("r"), productId, qty });
    savePresets();
    $("#preset-dialog").close();
    renderPresets();
    toast(existing ? "Preset updated." : "Preset added.");
  });

  $("#pr-del").addEventListener("click", () => {
    const n = pr.sel.size;
    if (!n) return;
    ask("Delete preset?", `${n} preset${n === 1 ? "" : "s"} will be removed. This can't be undone.`, () => {
      presets = presets.filter((x) => !pr.sel.has(x.id));
      pr.sel.clear(); savePresets(); renderPresets();
      toast(`${n} preset${n === 1 ? "" : "s"} deleted.`);
    });
  });

  $("#pr-apply").addEventListener("click", () => {
    const picked = presets.filter((x) => pr.sel.has(x.id));
    if (!picked.length) return;
    picked.forEach((x) => state.cart.set(x.productId, (state.cart.get(x.productId) || 0) + x.qty));
    $("#presets-dialog").close();
    renderItems(); renderCart();
    toast(`${picked.length} preset${picked.length === 1 ? "" : "s"} added to the quotation.`);
  });

  /* ---------- The quotation sheet (laid out like the Colorways PDF) ---------- */

  const shortName = (c) => (t(c.company).split(/\s+/)[0] || "CLIENT").replace(/[^A-Za-z0-9]/g, "").toUpperCase() || "CLIENT";
  const fileBase = (q) => { const d = new Date(`${q.date}T00:00:00`); return `${pad(d.getMonth() + 1)}${pad(d.getDate())}${d.getFullYear()}-${shortName(q.client)}-QUOTATION`; };

  function draft() {
    const c = getClient(), me = auth.session();
    const until = new Date(); until.setDate(until.getDate() + QUOTE.validDays);
    return {
      id: store.newId("q"), number: nextNumber(), date: isoDate(new Date()), validDays: QUOTE.validDays, validUntil: isoDate(until),
      client: { company: t(c.company), name: t(c.name), designation: t(c.designation), address: t(c.address), mobile: t(c.mobile), paymentTerms: t(c.paymentTerms) }, clientRef: c.id,
      wholesale: state.wholesale,
      items: cartRows().map((r) => ({ productId: r.p.id, item: t(r.p.name), description: t(r.p.description), uom: t(r.p.uom), qty: r.qty, price: r.price, amount: r.amount })),
      total: total(), terms: QUOTE.terms, signer: QUOTE.signer,
      createdBy: (me && (me.name || me.email)) || "", createdAt: new Date().toISOString(),
    };
  }

  function sheetHtml(q) {
    const c = q.client;
    const rows = q.items.map((i) => `<tr><td>${esc(i.qty)}</td><td>${esc(i.uom)}</td><td>${esc(i.item)}</td><td>${esc(i.description)}</td><td>${P(i.price)}</td><td>${P(i.amount)}</td></tr>`).join("");
    let footer = "";
    try {
      const f = JSON.parse(localStorage.getItem(FOOTER_KEY) || "null");
      if (f && t(f.text)) footer = `<div class="sheet__gen" style="text-align:${["left", "center", "right"].includes(f.align) ? f.align : "center"}">${esc(t(f.text)).replace(/\n/g, "<br>")}</div>`;
    } catch (_) { /* no footer saved */ }
    return `
      <div class="sheet__head"><img class="sheet__logo" src="../Images/colorwaysLogo.jpg" alt=""><strong>${esc(QUOTE.company)}</strong><div>${esc(QUOTE.address)}</div><div>${esc(QUOTE.phones)}</div></div>
      <div class="sheet__to"><strong>TO:</strong><br><br><strong>${esc(c.name)}</strong><br>${esc(c.designation)}${c.designation ? "<br>" : ""}${esc(c.company)}<br>${esc(c.address)}</div>
      <div class="sheet__subj"><strong>SUBJECT: ${esc(QUOTE.subject)}</strong><strong>Date: ${esc(niceDate(q.date))}</strong></div>
      <table class="sheet__t"><colgroup><col style="width:6%"><col style="width:9%"><col style="width:25%"><col style="width:26%"><col style="width:16%"><col style="width:18%"></colgroup>
        <thead><tr><th>QTY</th><th>UOM</th><th>ITEM</th><th>DESCRIPTION</th><th>UNIT PRICE</th><th>TOTAL PRICE</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="sheet__end">**** NOTHING FOLLOWS ****</div>
      <div class="sheet__sum"><strong>TOTAL QUOTED PRICE:&nbsp; ${P(q.total)}</strong></div>
      <div class="sheet__terms"><strong>TERMS AND CONDITIONS:</strong>${q.terms.map((x, i) => `<p>${i + 1}. ${esc(x)}</p>`).join("")}</div>
      <img class="sheet__sig" src="${esc(QUOTE.signature)}" alt="" onerror="this.style.display='none'">
      <div class="sheet__sign"><strong>${esc(q.signer)}</strong><br>${esc(QUOTE.company)}</div>
      <div class="sheet__gen">*** THIS IS SYSTEM GENERATED QUOTATION ***</div>${footer}`;
  }

  function ready() {
    if (!getClient()) { toast("Choose or add a client first.", 3200); return false; }
    if (!cartRows().length) { toast("Add at least one item to the quotation first.", 3200); return false; }
    return true;
  }

  $("#preview").addEventListener("click", () => {
    if (!ready()) return;
    $("#preview-body").innerHTML = sheetHtml(draft());
    $("#preview-dialog").showModal();
  });

  // Edit Quotation: back to the table to fix mistakes, then preview again.
  $("#pv-edit").addEventListener("click", () => {
    $("#preview-dialog").close();
    toast("Make your changes, then press Preview Quotation again.", 3500);
    const first = els.cart.querySelector("input.input");
    if (first) first.focus();
  });

  // Delete: throws this quotation away and starts over.
  $("#pv-delete").addEventListener("click", () => {
    ask("Delete quotation?", "This quotation will be discarded and the Quotation Items Table cleared.", () => {
      $("#preview-dialog").close();
      resetTx();
      toast("Quotation deleted.");
    });
  });

  function updateClientRecord(q) {
    const client = getClient();
    if (!client) return;
    if (!Array.isArray(client.purchased)) client.purchased = [];
    q.items.forEach((it) => {
      const name = it.item + (it.description ? ` ${it.description}` : "");
      const seen = client.purchased.find((p) => t(p.item).toLowerCase() === name.toLowerCase());
      if (seen) seen.qty = String(num(seen.qty) + it.qty); else client.purchased.push({ item: name, qty: String(it.qty) });
    });
    client.quotations = (Number(client.quotations) || 0) + 1;
    store.saveClients();
  }

  // Saves the quotation, then prints it. In the print window choose "Save as PDF" to keep the file;
  // the suggested file name is already filled in, e.g. 10142026-ADAMANTEM-QUOTATION.
  function saveAndPrint() {
    if (!ready()) return;
    const q = draft();
    store.quotations.unshift(q);
    store.saveQuotations();
    updateClientRecord(q);
    store.addLog({ activity: "Quotation Created", module: "Quotations", detail: `Created ${q.number} for ${q.client.name} (${q.client.company}), total ${P(q.total)}.` });
    if ($("#preview-dialog").open) $("#preview-dialog").close();

    $("#sheet").innerHTML = sheetHtml(q);
    const oldTitle = document.title;
    document.title = fileBase(q);
    const done = () => { window.removeEventListener("afterprint", done); document.title = oldTitle; $("#sheet").innerHTML = ""; resetTx(); toast(`${q.number} saved.`, 3200); };
    window.addEventListener("afterprint", done);
    window.print();
  }
  $("#save-print").addEventListener("click", saveAndPrint);
  $("#pv-save").addEventListener("click", saveAndPrint);

  renderFilters(); renderItems(); renderCart(); renderClients();
})();
