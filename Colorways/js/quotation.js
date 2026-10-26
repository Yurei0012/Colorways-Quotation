/* Quotation workspace — catalogue, client selection, reusable presets and quotation saving. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return;

  const { $, escapeHtml, toast, store } = app;
  const INVENTORY_KEY = "colorways.inventory";
  const PRESETS_KEY = "colorways.quotation.presets";
  const IMAGE_DIR = "../Images/inventory/";
  const fallbackItems = [
    { id: "i1", name: "A4 Bondpaper 70gsm", brand: "Double A", sku: "INV-001", category: "Paper", stock: 24, uom: "ream", retailPrice: 198, wholesalePrice: 189, image: `${IMAGE_DIR}bond-paper.svg` },
    { id: "i2", name: "G2 Gel Pen 0.7mm Black", brand: "Pilot", sku: "INV-002", category: "Writing", stock: 18, uom: "box", retailPrice: 79.2, wholesalePrice: 75.6, image: `${IMAGE_DIR}gel-pen.svg` },
    { id: "i3", name: "Brother Label Tape TZe-231", brand: "Brother", sku: "INV-003", category: "Labels & Tape", stock: 0, uom: "pc", retailPrice: 427.9, wholesalePrice: 408.45, image: `${IMAGE_DIR}label-tape.svg` },
    { id: "i4", name: "Mongol #2 Pencil (Box of 12)", brand: "Faber-Castell", sku: "INV-004", category: "Writing", stock: 5, uom: "box", retailPrice: 105.6, wholesalePrice: 100.8, image: `${IMAGE_DIR}pencils.svg` },
    { id: "i5", name: "Epson 003 Ink Black 65ml", brand: "Epson", sku: "INV-005", category: "Ink & Toner", stock: 7, uom: "pc", retailPrice: 313.5, wholesalePrice: 299.25, image: `${IMAGE_DIR}ink-bottle.svg` },
    { id: "i6", name: "Manila Folder Long (100s)", brand: "Best Buy", sku: "INV-006", category: "Filing", stock: 32, uom: "pack", retailPrice: 236.5, wholesalePrice: 225.75, image: `${IMAGE_DIR}folder.svg` },
    { id: "i7", name: "Stapler No. 35", brand: "Max", sku: "INV-007", category: "Office Supplies", stock: 12, uom: "pc", retailPrice: 159.5, wholesalePrice: 152.25, image: `${IMAGE_DIR}stapler.svg` },
    { id: "i8", name: "Packaging Tape 48mm", brand: "Scotch", sku: "INV-009", category: "Labels & Tape", stock: 40, uom: "roll", retailPrice: 42.35, wholesalePrice: 40.43, image: `${IMAGE_DIR}packaging-tape.svg` },
  ];

  const text = (value) => String(value ?? "").trim();
  const esc = (value) => escapeHtml(text(value));
  const money = (value) => `₱${Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const docMoney = (value) => `P${Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const dateLong = (date) => new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric" }).format(date);

  function readArray(key, fallback = []) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return fallback;
      const value = JSON.parse(raw);
      return Array.isArray(value) ? value : fallback;
    } catch (error) {
      console.error(`Could not read ${key} from browser storage.`, error);
      toast("Saved browser data could not be read. Please check this browser's storage settings.", 5000);
      return fallback;
    }
  }

  let inventory = readArray(INVENTORY_KEY, fallbackItems).filter((item) => item && typeof item === "object");
  const selectedProductIds = new Set();
  const selectedCartIds = new Set();
  let cart = [];
  let clients = store.clients;
  let selectedClientId = clients[0]?.id || "";
  let presets = readArray(PRESETS_KEY);
  let editingClientId = null;
  let editingPresetId = null;
  let editingQuotation = null;
  let savedQuotationId = null;
  let savedQuotations = [];
  let quotationsReady = false;
  let initialClientValues = {};
  let saving = false;

  const productGrid = $("#product-grid");
  const quoteItems = $("#quote-items");
  const searchInput = $("#product-search");
  const uomFilter = $("#uom-filter");
  const brandFilter = $("#brand-filter");
  const clientSelect = $("#client-select");
  const wholesaleToggle = $("#wholesale-toggle");
  const clientDialog = $("#client-dialog");
  const clientForm = $("#client-form");
  const presetDialog = $("#preset-dialog");
  const presetEditor = $("#preset-editor");
  const previewDialog = $("#preview-dialog");

  const findProduct = (id) => inventory.find((item) => String(item.id) === String(id));
  const productFor = (line) => findProduct(line.itemId) || line.snapshot || null;
  const selectedClient = () => clients.find((client) => String(client.id) === String(selectedClientId)) || null;
  const currentUnitPrice = (item, line) => line?.unitPrice !== undefined
    ? Number(line.unitPrice) || 0
    : Number(wholesaleToggle.checked ? item.wholesalePrice : item.retailPrice) || 0;
  const cartTotal = () => cart.reduce((sum, line) => sum + line.qty * currentUnitPrice(productFor(line), line), 0);
  const canEditDraft = () => !savedQuotationId || Boolean(editingQuotation);

  function initFilters() {
    const units = [...new Set(inventory.map((item) => text(item.uom).toLowerCase()).filter(Boolean))].sort();
    const brands = [...new Set(inventory.map((item) => text(item.brand)).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    uomFilter.innerHTML = `<option value="all">All units</option>${units.map((unit) => `<option value="${esc(unit)}">${esc(unit[0].toUpperCase() + unit.slice(1))}</option>`).join("")}`;
    brandFilter.innerHTML = `<option value="all">All brands</option>${brands.map((brand) => `<option value="${esc(brand)}">${esc(brand)}</option>`).join("")}`;
  }

  function visibleProducts() {
    const query = searchInput.value.trim().toLowerCase();
    return inventory.filter((item) => {
      const matchesQuery = !query || [item.name, item.brand, item.sku, item.category].some((value) => text(value).toLowerCase().includes(query));
      const matchesUnit = uomFilter.value === "all" || text(item.uom).toLowerCase() === uomFilter.value;
      const matchesBrand = brandFilter.value === "all" || text(item.brand) === brandFilter.value;
      return matchesQuery && matchesUnit && matchesBrand;
    });
  }

  function renderProducts() {
    const items = visibleProducts();
    $("#product-count").textContent = `${items.length} product${items.length === 1 ? "" : "s"}`;
    if (!items.length) {
      productGrid.innerHTML = `<div class="catalog-empty"><strong>No matching products</strong><span>Try changing the search or filters.</span></div>`;
      updateSelectionCount();
      return;
    }
    productGrid.innerHTML = items.map((item) => {
      const id = esc(item.id);
      const image = text(item.image);
      const stock = Math.max(0, Number(item.stock) || 0);
      const unitPrice = currentUnitPrice(item);
      const hasWholesale = item.wholesalePrice !== undefined && item.wholesalePrice !== null && text(item.wholesalePrice) !== "";
      return `<label class="product-card${selectedProductIds.has(String(item.id)) ? " is-selected" : ""}">
        <input class="product-card__check" type="checkbox" value="${id}" aria-label="Select ${esc(item.name)}"${selectedProductIds.has(String(item.id)) ? " checked" : ""}${!canEditDraft() ? " disabled" : ""}>
        <span class="product-card__image">${image ? `<img src="${esc(image)}" alt="" loading="lazy" onerror="var p=this.parentElement;p.innerHTML='<span class=&quot;product-card__fallback&quot;>CW</span>'">` : `<span class="product-card__fallback">CW</span>`}</span>
        <span class="product-card__copy">
          <strong class="product-card__name">${esc(item.name || "Untitled item")}</strong>
          <span class="product-card__brand">${esc(item.brand || "Unbranded")} · ${esc(item.sku || "No SKU")}</span>
          <span class="product-card__meta"><span class="product-chip">${esc(item.uom || "Unit")}</span><span class="product-stock${stock < 8 ? " is-low" : ""}">${stock} in stock</span></span>
          <span class="product-price">${wholesaleToggle.checked && !hasWholesale ? "Wholesale price unavailable" : money(unitPrice)}<small>${wholesaleToggle.checked ? "wholesale" : "retail"}</small></span>
        </span>
      </label>`;
    }).join("");
    updateSelectionCount();
  }

  function updateSelectionCount() {
    const count = selectedProductIds.size;
    $("#selection-count").textContent = `${count} selected`;
    $("#add-selected").disabled = !count || !canEditDraft();
    app.hydrateIcons(productGrid);
  }

  function renderClients() {
    clients = store.clients;
    if (!clients.some((client) => String(client.id) === String(selectedClientId))) selectedClientId = clients[0]?.id || "";
    clientSelect.innerHTML = clients.length
      ? clients.map((client) => `<option value="${esc(client.id)}"${String(client.id) === String(selectedClientId) ? " selected" : ""}>${esc(client.company || client.name)} · ${esc(client.name)}</option>`).join("")
      : `<option value="">No clients yet</option>`;
    clientSelect.disabled = !clients.length || !canEditDraft();
    $("#edit-client").disabled = !selectedClient() || !canEditDraft();
    renderClientSummary();
  }

  function renderClientSummary() {
    const client = selectedClient();
    $("#client-summary").innerHTML = client
      ? `<strong>${esc(client.name)}${client.designation ? ` · ${esc(client.designation)}` : ""}</strong><span>${esc(client.address || "No address on file")}${client.mobile ? ` · ${esc(client.mobile)}` : ""}</span>`
      : `<span>Add a client to prepare this quotation.</span>`;
    updateQuoteActions();
  }

  function renderCart() {
    cart = cart.filter((line) => productFor(line));
    if (!cart.length) {
      quoteItems.innerHTML = `<tr><td colspan="5" class="cart-empty"><span class="empty-cart-icon"><i data-icon="list" data-size="21"></i></span><strong>Your quotation is empty</strong><span>Add items from the catalogue to get started.</span></td></tr>`;
    } else {
      quoteItems.innerHTML = cart.map((line) => {
        const item = productFor(line);
        const price = currentUnitPrice(item, line);
        return `<tr data-cart-id="${esc(line.itemId)}">
          <td class="quote-check"><input type="checkbox" data-cart-select="${esc(line.itemId)}" aria-label="Select ${esc(item.name)} for removal"${selectedCartIds.has(String(line.itemId)) ? " checked" : ""}${!canEditDraft() ? " disabled" : ""}></td>
          <td><span class="cart-item-name" title="${esc(item.name)}">${esc(item.name)}</span><span class="cart-item-sub">${esc(item.brand || "No brand")} · ${esc(item.uom || "unit")}</span></td>
          <td><input class="cart-qty" type="number" min="1" step="1" value="${line.qty}" data-qty="${esc(line.itemId)}" aria-label="Quantity of ${esc(item.name)}"${!canEditDraft() ? " disabled" : ""}></td>
          <td>${money(price)}</td><td>${money(price * line.qty)}</td>
        </tr>`;
      }).join("");
    }
    const quantity = cart.reduce((sum, line) => sum + line.qty, 0);
    $("#cart-count").textContent = `${quantity} item${quantity === 1 ? "" : "s"}`;
    $("#quote-subtotal").textContent = money(cartTotal());
    $("#quote-total").textContent = money(cartTotal());
    $("#delete-selected-items").disabled = !selectedCartIds.size || !canEditDraft();
    app.hydrateIcons(quoteItems);
    updateQuoteActions();
  }

  function updateQuoteActions() {
    const ready = cart.length > 0 && Boolean(selectedClient());
    $("#preview-quote").disabled = !ready;
    $("#save-quote").disabled = !ready || saving || !quotationsReady || Boolean(savedQuotationId && !editingQuotation);
    wholesaleToggle.disabled = !canEditDraft();
    $("#manage-presets").disabled = !canEditDraft();
    $("#reset-quote").title = savedQuotationId ? "Start a new quotation" : "Reset current quotation";
  }

  function render() {
    renderProducts();
    renderClients();
    renderCart();
    updateQuoteActions();
  }

  function setClientForm(client = null) {
    editingClientId = client?.id || null;
    $("#client-dialog-title").textContent = client ? "Edit client information" : "New client";
    $("#client-submit").textContent = client ? "Save changes" : "Add client";
    initialClientValues = Object.fromEntries(["name", "company", "address", "mobile", "designation", "paymentTerms"]
      .map((key) => [key, text(client?.[key])]));
    Object.entries(initialClientValues).forEach(([key, value]) => { clientForm.elements[key].value = value; });
    clientDialog.showModal();
    clientForm.elements.name.focus();
  }

  async function saveClient(event) {
    event.preventDefault();
    if (!clientForm.reportValidity()) return;
    const values = Object.fromEntries(["name", "company", "address", "mobile", "designation", "paymentTerms"]
      .map((key) => [key, text(clientForm.elements[key].value)]));
    const current = editingClientId ? store.clients.find((client) => String(client.id) === String(editingClientId)) : null;
    const duplicate = !current && store.clients.some((client) => text(client.name).toLowerCase() === values.name.toLowerCase()
      && text(client.company).toLowerCase() === values.company.toLowerCase());
    if (duplicate) {
      toast("A client with this contact name and company already exists.", 4000);
      clientForm.elements.company.focus();
      return;
    }
    const next = current ? { ...current, ...values } : {
      id: store.newId("c"),
      ...values,
      clientId: String(Math.max(0, ...store.clients.map((client) => Number(client.clientId) || 0)) + 1),
      purchased: [],
      quotations: 0,
    };
    try {
      const saved = current
        ? await window.ColorwaysClientApi.update(next)
        : await window.ColorwaysClientApi.create(next);
      if (current) Object.assign(current, saved);
      else store.clients.push(saved);
      selectedClientId = saved.id;
      clientDialog.close();
      renderClients();
      toast(current ? "Client information updated." : "New client added.");
    } catch (error) {
      console.error("Could not save client information to the database.", error);
      toast(error.message || "Client could not be saved to the database.", 4500);
    }
  }

  function addSelectedProducts() {
    if (!canEditDraft()) return;
    if (!selectedProductIds.size) {
      toast("Select at least one product to add.");
      return;
    }
    let added = 0;
    let missingWholesale = 0;
    selectedProductIds.forEach((id) => {
      const item = findProduct(id);
      if (!item) return;
      if (wholesaleToggle.checked && (item.wholesalePrice === undefined || item.wholesalePrice === null || text(item.wholesalePrice) === "")) {
        missingWholesale += 1;
        return;
      }
      const existing = cart.find((line) => String(line.itemId) === String(item.id));
      if (existing) existing.qty += 1;
      else cart.push({ itemId: item.id, qty: 1 });
      added += 1;
    });
    selectedProductIds.clear();
    render();
    if (missingWholesale) toast(`${missingWholesale} item${missingWholesale === 1 ? "" : "s"} skipped because no wholesale price is set in inventory.`, 4500);
    else if (added) toast(`${added} product${added === 1 ? "" : "s"} added to the quotation.`);
  }

  function changeQuantity(input) {
    const quantity = Number(input.value);
    const line = cart.find((entry) => String(entry.itemId) === input.dataset.qty);
    if (!line) return;
    if (!Number.isInteger(quantity) || quantity < 1) {
      input.setAttribute("aria-invalid", "true");
      return;
    }
    input.removeAttribute("aria-invalid");
    line.qty = quantity;
    const item = productFor(line);
    input.closest("tr").cells[4].textContent = money(currentUnitPrice(item, line) * line.qty);
    $("#quote-subtotal").textContent = money(cartTotal());
    $("#quote-total").textContent = money(cartTotal());
  }

  function removeSelectedItems() {
    if (!selectedCartIds.size || !canEditDraft()) return;
    const client = selectedClient();
    cart.filter((line) => selectedCartIds.has(String(line.itemId))).forEach((line) => {
      const item = productFor(line);
      store.archive("Quotation Item", {
        name: item.name, brand: item.brand || "", sku: item.sku || "", uom: item.uom || "",
        qty: line.qty, unitPrice: currentUnitPrice(item, line),
        client: client ? client.name : "", company: client ? client.company : "",
      });
    });
    cart = cart.filter((line) => !selectedCartIds.has(String(line.itemId)));
    selectedCartIds.clear();
    renderCart();
    toast("Selected quotation items removed.");
  }

  function resetTransaction() {
    const hasChanges = cart.length > 0 || savedQuotationId;
    if (hasChanges && !window.confirm("Start a new quotation? The current transaction will be cleared.")) return;
    cart = [];
    selectedProductIds.clear();
    selectedCartIds.clear();
    savedQuotationId = null;
    editingQuotation = null;
    selectedClientId = store.clients[0]?.id || "";
    wholesaleToggle.checked = false;
    $("#save-note").textContent = "";
    $("#save-quote").innerHTML = `<i data-icon="check" data-size="15"></i> Save quotation`;
    render();
  }

  function quoteNumber(existing) {
    const numbers = existing.map((quotation) => String(quotation?.quotationNo || quotation?.number || "")).filter((number) => /^\d+$/.test(number)).map(Number);
    let candidate = numbers.length ? Math.max(...numbers) + 1 : Number(String(Date.now()).slice(-10));
    const used = new Set(numbers.map(String));
    while (used.has(String(candidate))) candidate += 1;
    return String(candidate);
  }

  function makeQuotation() {
    const client = selectedClient();
    const now = new Date();
    const validUntil = new Date(now);
    validUntil.setDate(validUntil.getDate() + 30);
    const preserveSavedContact = editingQuotation
      && text(client.name) === text(editingQuotation.client)
      && text(client.company) === text(editingQuotation.company)
      && text(client.designation) === text(editingQuotation.designation);
    return {
      quotationNo: editingQuotation?.quotationNo || quoteNumber(savedQuotations),
      id: editingQuotation?.id || store.newId("q"),
      clientId: client.id,
      client: client.name || client.company,
      company: client.company || client.name,
      contact: preserveSavedContact ? editingQuotation.contact : [client.name, client.designation].filter(Boolean).join(" · "),
      address: client.address || "—",
      mobile: client.mobile || "",
      designation: client.designation || "",
      payment: client.paymentTerms || "As agreed",
      date: editingQuotation?.date || dateLong(now),
      validUntil: editingQuotation?.validUntil || dateLong(validUntil),
      savedDate: editingQuotation?.savedDate || now.toISOString(),
      createdAt: editingQuotation?.createdAt || now.toISOString(),
      createdBy: editingQuotation?.createdBy || window.ColorwaysAuth.session()?.name || window.ColorwaysAuth.session()?.email || "Workspace user",
      status: editingQuotation?.status || "Not Ordered",
      wholesale: wholesaleToggle.checked,
      total: cartTotal(),
      items: cart.map((line) => {
        const item = productFor(line);
        const unitPrice = currentUnitPrice(item, line);
        return {
          itemId: line.itemId,
          name: item.name,
          brand: item.brand || "",
          uom: item.uom || "",
          description: item.description || item.category || "",
          qty: line.qty,
          unitPrice,
          amount: line.qty * unitPrice,
        };
      }),
    };
  }

  async function saveQuotation() {
    if (saving || (savedQuotationId && !editingQuotation)) return;
    if (!quotationsReady) {
      toast("Quotations are still loading. Please try again in a moment.");
      return;
    }
    const client = selectedClient();
    if (!client) {
      toast("Select a client before saving the quotation.");
      return;
    }
    if (!cart.length) {
      toast("Add at least one item before saving the quotation.");
      return;
    }
    saving = true;
    updateQuoteActions();
    try {
      const quotation = makeQuotation();
      const wasEditing = Boolean(editingQuotation);
      const saved = wasEditing
        ? await window.ColorwaysQuotationApi.update(quotation)
        : await window.ColorwaysQuotationApi.create(quotation);
      const existingIndex = savedQuotations.findIndex((record) => String(record.id) === String(saved.id));
      if (existingIndex < 0) savedQuotations.push(saved);
      else savedQuotations[existingIndex] = saved;
      savedQuotationId = saved.id;
      editingQuotation = null;
      store.addLog({
        activity: wasEditing ? "Quotation Updated" : "Quotation Created",
        module: "Quotations",
        detail: `${wasEditing ? "Updated" : "Saved"} quotation QT-${quotation.quotationNo} for ${quotation.company}.`,
      });
      $("#save-note").textContent = `QT-${quotation.quotationNo} ${wasEditing ? "updated" : "saved"}. Open Saved Quotations to view it.`;
      $("#save-quote").innerHTML = `<i data-icon="check" data-size="15"></i> Quotation ${wasEditing ? "updated" : "saved"}`;
      selectedProductIds.clear();
      render();
      toast(`Quotation QT-${quotation.quotationNo} ${wasEditing ? "updated" : "saved"}.`);
    } catch (error) {
      console.error("Could not save quotation.", error);
      toast(error.message || "Quotation could not be saved to the database.", 4500);
    } finally {
      saving = false;
      updateQuoteActions();
      app.hydrateIcons($("#save-quote"));
    }
  }

  function documentMarkup(quotation) {
    const client = selectedClient();
    const rows = quotation.items.map((item) => `<tr>
      <td>${Number(item.qty)}</td><td>${esc(item.uom || "—")}</td><td>${esc(item.name)}</td>
      <td>${esc(item.description || item.brand || "—")}</td><td>${docMoney(item.unitPrice)}</td><td>${docMoney(item.amount)}</td>
    </tr>`).join("");
    const recipientName = quotation.client || "Client";
    const designation = client?.designation || quotation.designation || "";
    const company = quotation.company || client?.company || "";
    const address = quotation.address || client?.address || "";
    const contact = client?.mobile || quotation.mobile || "";
    const date = quotation.date || dateLong(new Date());
    return `<header class="quotation-document__brand">
      <img src="../Images/colorwaysLogo.jpg" alt="Colorways logo">
      <strong>COLORWAYS OFFICE AND SCHOOL SUPPLIES</strong>
      <address>0521 Arnaldo Highway, Brgy. Santiago, General Trias City, Cavite<br>(046) 4873741 / 09660042202</address>
    </header>
    <section class="quotation-document__recipient"><strong>TO:</strong><strong>${esc(recipientName)}</strong>${designation ? `<span>${esc(designation)}</span><br>` : ""}${company ? `<span>${esc(company)}</span><br>` : ""}<span>${esc(address)}</span>${contact ? `<br><span>${esc(contact)}</span>` : ""}</section>
    <div class="quotation-document__subject"><span>SUBJECT: QUOTATION FOR REQUESTED ITEMS</span><span>Date: ${esc(date)}<br>No.: QT-${esc(quotation.quotationNo)}</span></div>
    <hr class="quotation-document__rule">
    <table class="quotation-document__table"><thead><tr><th>QTY</th><th>UOM</th><th>ITEM</th><th>DESCRIPTION</th><th>UNIT PRICE</th><th>TOTAL PRICE</th></tr></thead><tbody>${rows || `<tr><td colspan="6" class="quotation-document__nothing">No items in this quotation.</td></tr>`}</tbody></table>
    <p class="quotation-document__nothing">**** NOTHING FOLLOWS ****</p>
    <div class="quotation-document__total">TOTAL QUOTED PRICE: &nbsp; ${docMoney(quotation.total)}</div>
    <section class="quotation-document__terms"><strong>TERMS AND CONDITIONS:</strong><p>1. Prices quoted herein are valid for thirty (30) days from the date of this quotation unless otherwise stated.</p><p>2. Delivery lead time is 1-3 days depending on order volume, and may take up to 7 days for bulk orders.</p></section>
    <section class="quotation-document__signature"><strong>RYUJI S. FLORENDO</strong><span>COLORWAYS OFFICE AND SCHOOL SUPPLIES</span></section>
    <p class="quotation-document__generated">*** THIS IS SYSTEM GENERATED QUOTATION ***</p>`;
  }

  function openPreview() {
    if (!cart.length || !selectedClient()) {
      toast("Add items and select a client before previewing.");
      return;
    }
    const saved = savedQuotationId && !editingQuotation
      ? savedQuotations.find((record) => String(record.id) === String(savedQuotationId))
      : null;
    const quotation = saved || makeQuotation();
    $("#quotation-document").innerHTML = documentMarkup(quotation);
    previewDialog.showModal();
  }

  function readPresets() {
    presets = readArray(PRESETS_KEY);
  }

  function savePresets(nextPresets) {
    try {
      localStorage.setItem(PRESETS_KEY, JSON.stringify(nextPresets));
      presets = nextPresets;
      renderPresets();
      return true;
    } catch (error) {
      console.error("Could not save quotation presets.", error);
      toast("Preset could not be saved. Browser storage may be unavailable or full.", 4500);
      return false;
    }
  }

  function renderPresets() {
    const host = $("#preset-list");
    host.innerHTML = presets.length ? presets.map((preset) => {
      const count = Array.isArray(preset.items) ? preset.items.length : 0;
      const itemCount = (preset.items || []).reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
      return `<article class="preset-row" data-preset-id="${esc(preset.id)}"><div><strong>${esc(preset.name)}</strong><small>${count} product${count === 1 ? "" : "s"} · ${itemCount} total units</small></div><div class="preset-row__actions"><button class="text-action" type="button" data-preset-action="apply" data-id="${esc(preset.id)}">Apply</button><button class="text-action" type="button" data-preset-action="edit" data-id="${esc(preset.id)}">Edit</button><button class="text-action text-action--danger" type="button" data-preset-action="delete" data-id="${esc(preset.id)}">Delete</button></div></article>`;
    }).join("") : `<div class="preset-empty">No presets saved yet. Save the current quotation items to create your first preset.</div>`;
  }

  function editPreset(preset) {
    editingPresetId = preset.id;
    presetEditor.hidden = false;
    presetEditor.innerHTML = `<h3>Edit preset</h3>
      <label class="quote-field"><span>Preset name</span><input id="preset-edit-name" maxlength="80" value="${esc(preset.name)}"></label>
      <div class="preset-editor-rows">${(preset.items || []).map((line) => {
        const product = findProduct(line.itemId);
        return `<div class="preset-editor-row" data-preset-item="${esc(line.itemId)}"><span>${esc(product?.name || line.name || "Unavailable item")}</span><input type="number" min="1" step="1" value="${Math.max(1, Number(line.qty) || 1)}" aria-label="Quantity for ${esc(product?.name || line.name || "item")}"><button type="button" data-preset-remove="${esc(line.itemId)}" aria-label="Remove ${esc(product?.name || "item")}">×</button></div>`;
      }).join("")}</div>
      <div class="preset-editor__actions"><button class="button button--ghost" type="button" data-preset-cancel>Cancel</button><button class="button" type="button" data-preset-save>Save changes</button></div>`;
    presetEditor.scrollIntoView({ block: "nearest" });
  }

  function savePresetFromDraft(event) {
    event.preventDefault();
    if (!cart.length) {
      toast("Add quotation items before saving a preset.");
      return;
    }
    const name = $("#preset-name").value.trim();
    if (!name) {
      $("#preset-name").focus();
      return;
    }
    const preset = { id: store.newId("p"), name, items: cart.map((line) => ({ itemId: line.itemId, qty: line.qty })) };
    if (savePresets([...presets, preset])) {
      $("#preset-name").value = "";
      toast(`Preset “${name}” saved.`);
    }
  }

  function applyPreset(preset) {
    if (!canEditDraft()) return;
    const missing = [];
    (preset.items || []).forEach((line) => {
      const product = findProduct(line.itemId);
      if (!product) {
        missing.push(line.name || "An unavailable item");
        return;
      }
      if (wholesaleToggle.checked && (product.wholesalePrice === undefined || product.wholesalePrice === null || text(product.wholesalePrice) === "")) {
        missing.push(product.name);
        return;
      }
      const qty = Math.max(1, Math.floor(Number(line.qty) || 1));
      const current = cart.find((entry) => String(entry.itemId) === String(product.id));
      if (current) current.qty += qty;
      else cart.push({ itemId: product.id, qty });
    });
    renderCart();
    if (missing.length) toast(`Unavailable items were skipped: ${missing.join(", ")}.`, 5000);
    else toast(`Preset “${preset.name}” applied.`);
  }

  function savePresetEdit() {
    const preset = presets.find((entry) => entry.id === editingPresetId);
    if (!preset) return;
    const name = $("#preset-edit-name").value.trim();
    const rows = Array.from(presetEditor.querySelectorAll(".preset-editor-row"));
    const items = rows.map((row) => ({ itemId: row.dataset.presetItem, qty: Number(row.querySelector("input").value) }));
    if (!name) {
      $("#preset-edit-name").focus();
      toast("Enter a name for this preset.");
      return;
    }
    if (!items.length) {
      toast("A preset must contain at least one item.");
      return;
    }
    if (items.some((item) => !Number.isInteger(item.qty) || item.qty < 1)) {
      toast("Preset quantities must be whole numbers greater than zero.");
      return;
    }
    if (savePresets(presets.map((entry) => entry.id === editingPresetId ? { ...entry, name, items } : entry))) {
      presetEditor.hidden = true;
      editingPresetId = null;
      toast("Preset updated.");
    }
  }

  function onPresetClick(event) {
    const button = event.target.closest("[data-preset-action]");
    if (button) {
      const preset = presets.find((entry) => entry.id === button.dataset.id);
      if (!preset) return;
      if (button.dataset.presetAction === "apply") applyPreset(preset);
      if (button.dataset.presetAction === "edit") editPreset(preset);
      if (button.dataset.presetAction === "delete") {
        if (!window.confirm(`Delete the “${preset.name}” preset?`)) return;
        if (savePresets(presets.filter((entry) => entry.id !== preset.id))) store.archive("Quotation Preset", preset);
        if (editingPresetId === preset.id) {
          presetEditor.hidden = true;
          editingPresetId = null;
        }
        toast("Preset deleted.");
      }
      return;
    }
    if (event.target.closest("[data-preset-save]")) savePresetEdit();
    if (event.target.closest("[data-preset-cancel]")) {
      presetEditor.hidden = true;
      editingPresetId = null;
    }
    const removeButton = event.target.closest("[data-preset-remove]");
    if (removeButton) removeButton.closest(".preset-editor-row").remove();
  }

  function restoreQuotationForEdit() {
    let raw;
    try {
      raw = sessionStorage.getItem("colorways.quotation.edit");
      sessionStorage.removeItem("colorways.quotation.edit");
    } catch (error) {
      console.error("Could not access the saved quotation edit request.", error);
      toast("Couldn't open the quotation for editing. Browser session storage may be unavailable.", 4500);
      return;
    }
    if (!raw) return;

    try {
      const quotation = JSON.parse(raw);
      if (!quotation || typeof quotation !== "object" || !quotation.id || !Array.isArray(quotation.items)) {
        toast("This saved quotation has invalid data and cannot be edited.", 4500);
        return;
      }
      editingQuotation = quotation;
      savedQuotationId = String(quotation.id);
      wholesaleToggle.checked = Boolean(quotation.wholesale);

      let client = store.clients.find((record) => String(record.id) === String(quotation.clientId));
      if (!client) {
        client = store.clients.find((record) => text(record.company).toLowerCase() === text(quotation.company).toLowerCase()
          && text(record.name).toLowerCase() === text(quotation.client).toLowerCase());
      }
      if (!client) {
        client = {
          id: `quotation-client-${quotation.id}`,
          name: quotation.client || "Quotation client",
          company: quotation.company || quotation.client || "",
          address: quotation.address || "",
          mobile: quotation.mobile || "",
          designation: quotation.designation || "",
          paymentTerms: quotation.payment || "",
        };
        store.clients.push(client);
      }
      selectedClientId = client.id;
      cart = quotation.items.map((item, index) => {
        const inventoryItem = findProduct(item.itemId) || inventory.find((record) => text(record.name).toLowerCase() === text(item.name || item.description).toLowerCase());
        const itemId = inventoryItem?.id || item.itemId || `saved-item-${index + 1}`;
        return {
          itemId,
          qty: Math.max(1, Math.floor(Number(item.qty ?? item.quantity) || 1)),
          unitPrice: Number(item.unitPrice ?? item.price) || 0,
          ...(inventoryItem ? {} : {
            snapshot: {
              id: itemId,
              name: item.name || item.description || "Saved quotation item",
              brand: item.brand || "",
              uom: item.uom || "",
              category: item.description || "",
              description: item.description || "",
              retailPrice: Number(item.unitPrice ?? item.price) || 0,
              wholesalePrice: Number(item.unitPrice ?? item.price) || 0,
            },
          }),
        };
      });
      $(".quote-heading h1").textContent = `Edit quotation QT-${quotation.quotationNo}`;
      $("#save-note").textContent = `Editing saved quotation QT-${quotation.quotationNo}. Save changes to update this record.`;
      $("#save-quote").innerHTML = `<i data-icon="check" data-size="15"></i> Save changes`;
    } catch (error) {
      console.error("Could not restore the saved quotation for editing.", error);
      editingQuotation = null;
      savedQuotationId = null;
      cart = [];
      toast("This saved quotation could not be loaded for editing.", 4500);
    }
  }

  productGrid.addEventListener("change", (event) => {
    const input = event.target.closest(".product-card__check");
    if (!input) return;
    if (input.checked) selectedProductIds.add(input.value);
    else selectedProductIds.delete(input.value);
    input.closest(".product-card").classList.toggle("is-selected", input.checked);
    updateSelectionCount();
  });
  searchInput.addEventListener("input", renderProducts);
  uomFilter.addEventListener("change", renderProducts);
  brandFilter.addEventListener("change", renderProducts);
  $("#add-selected").addEventListener("click", addSelectedProducts);
  quoteItems.addEventListener("change", (event) => {
    const input = event.target.closest("[data-cart-select]");
    if (input) {
      if (input.checked) selectedCartIds.add(input.dataset.cartSelect);
      else selectedCartIds.delete(input.dataset.cartSelect);
      $("#delete-selected-items").disabled = !selectedCartIds.size || !canEditDraft();
      return;
    }
    const quantity = event.target.closest("[data-qty]");
    if (quantity) changeQuantity(quantity);
  });
  quoteItems.addEventListener("blur", (event) => {
    const input = event.target.closest("[data-qty][aria-invalid='true']");
    if (!input) return;
    input.value = "1";
    input.removeAttribute("aria-invalid");
    const line = cart.find((entry) => String(entry.itemId) === input.dataset.qty);
    if (line) {
      line.qty = 1;
      input.closest("tr").cells[4].textContent = money(currentUnitPrice(productFor(line), line));
    }
    $("#quote-subtotal").textContent = money(cartTotal());
    $("#quote-total").textContent = money(cartTotal());
    toast("Quantity must be a whole number greater than zero.");
  }, true);
  $("#delete-selected-items").addEventListener("click", removeSelectedItems);
  clientSelect.addEventListener("change", () => {
    selectedClientId = clientSelect.value;
    renderClientSummary();
  });
  $("#edit-client").addEventListener("click", () => {
    const client = selectedClient();
    if (client) setClientForm(client);
  });
  $("#new-client").addEventListener("click", () => setClientForm());
  clientForm.addEventListener("submit", saveClient);
  $("#client-reset").addEventListener("click", () => {
    Object.entries(initialClientValues).forEach(([key, value]) => { clientForm.elements[key].value = value; });
  });
  wholesaleToggle.addEventListener("change", () => {
    if (editingQuotation) {
      cart.forEach((line) => {
        if (findProduct(line.itemId)) delete line.unitPrice;
      });
    }
    renderProducts();
    renderCart();
  });
  $("#reset-quote").addEventListener("click", resetTransaction);
  $("#save-quote").addEventListener("click", saveQuotation);
  $("#preview-quote").addEventListener("click", openPreview);
  $("#manage-presets").addEventListener("click", () => {
    readPresets();
    renderPresets();
    presetEditor.hidden = true;
    presetDialog.showModal();
  });
  $("#preset-form").addEventListener("submit", savePresetFromDraft);
  $("#preset-list").addEventListener("click", onPresetClick);
  presetEditor.addEventListener("click", onPresetClick);
  $("#print-quote").addEventListener("click", () => {
    document.body.classList.add("print-quotation");
    window.print();
  });
  window.addEventListener("afterprint", () => document.body.classList.remove("print-quotation"));
  [clientDialog, presetDialog, previewDialog].forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
      const closeButton = event.target.closest("[data-dialog-close]");
      if (closeButton) dialog.close();
    });
  });

  initFilters();
  render();
  window.ColorwaysClientApi.list().then((records) => {
    store.clients.splice(0, store.clients.length, ...records);
    store.saveClients();
    if (!store.clients.some((client) => String(client.id) === String(selectedClientId))) {
      selectedClientId = store.clients[0]?.id || "";
    }
    renderClients();
    restoreQuotationForEdit();
  }).catch((error) => {
    console.error("Could not load clients from the database.", error);
    store.clients.splice(0, store.clients.length);
    selectedClientId = "";
    renderClients();
    restoreQuotationForEdit();
    toast(error.message || "Clients could not be loaded from the database.", 5000);
  });
  window.ColorwaysQuotationApi.list().then((records) => {
    savedQuotations = records;
    quotationsReady = true;
    updateQuoteActions();
  }).catch((error) => {
    console.error("Could not load quotations from the database.", error);
    toast(error.message || "Saved quotations could not be loaded from the database.", 5000);
  });
  window.ColorwaysInventoryApi.list().then((catalogue) => {
    if (!catalogue.items.length) return;
    inventory = catalogue.items.filter((item) => item && typeof item === "object");
    initFilters();
    renderProducts();
    renderCart();
  }).catch((error) => {
    console.error("Could not load the shared inventory catalogue.", error);
    toast(error.message || "The shared inventory catalogue could not be loaded.", 5000);
  });
})();