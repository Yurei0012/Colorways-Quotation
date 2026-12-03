/* Quotation workspace — catalogue, client selection, reusable presets and local quotation saving. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return;

  const { $, escapeHtml, toast, api, reportError, confirm: askConfirm } = app;
  const text = (value) => String(value ?? "").trim();
  const esc = (value) => escapeHtml(text(value));
  const money = (value) => `₱${Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const docMoney = (value) => `PHP ${Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const dateLong = (date) => new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric" }).format(date);
  const DEFAULT_TERMS = [
    "1. Prices quoted herein are valid for thirty (30) days from the date of this quotation unless otherwise stated.",
    "2. Delivery lead time is 1-3 days depending on order volume, and may take up to 7 days for bulk orders.",
  ];

  // Catalogue, clients and presets come from the server (MySQL); load() at the bottom fills them in.
  let inventory = [];
  const selectedProductIds = new Set();
  const selectedCartIds = new Set();
  let cart = [];
  let clients = [];
  let selectedClientId = clients[0]?.id || "";
  let presets = [];
  let savedQuotation = null;   // the record the server returned for the quotation just saved
  let footer = null;           // PDF footer chosen in Settings
  let terms = DEFAULT_TERMS;
  let editingClientId = null;
  let editingPresetId = null;
  let editingQuotation = null;
  let savedQuotationId = null;
  let initialClientValues = {};
  const CLIENT_FIELDS = ["company", "tinNumber", "industry", "address", "mobile", "landline", "name", "designation", "paymentTerms"];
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
      const outOfStock = stock <= 0;
      const unitPrice = currentUnitPrice(item);
      const hasWholesale = item.wholesalePrice !== undefined && item.wholesalePrice !== null && text(item.wholesalePrice) !== "";
      return `<label class="product-card${selectedProductIds.has(String(item.id)) ? " is-selected" : ""}${outOfStock ? " is-out-of-stock" : ""}">
        <input class="product-card__check" type="checkbox" value="${id}" aria-label="Select ${esc(item.name)}"${selectedProductIds.has(String(item.id)) ? " checked" : ""}${!canEditDraft() || outOfStock ? " disabled" : ""}>
        <span class="product-card__image">${image ? `<img src="${esc(image)}" alt="" loading="lazy" onerror="var p=this.parentElement;this.remove();if(p)p.innerHTML='<span class=&quot;product-card__fallback&quot;>CW</span>'">` : `<span class="product-card__fallback">CW</span>`}</span>
        <span class="product-card__copy">
          <strong class="product-card__name">${esc(item.name || "Untitled item")}</strong>
          <span class="product-card__brand">${esc(item.brand || "Unbranded")} · ${esc(item.sku || "No SKU")}</span>
          <span class="product-card__meta"><span class="product-chip">${esc(item.uom || "Unit")}</span><span class="product-stock${stock < 8 ? " is-low" : ""}${outOfStock ? " is-out-of-stock" : ""}">${outOfStock ? "Out of stock · cannot quote" : `${stock} in stock`}</span></span>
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
      ? `<strong>${esc(client.name)}${client.designation ? ` · ${esc(client.designation)}` : ""}</strong><span>${esc(client.companyCode || "")}${client.tinNumber ? ` · TIN ${esc(client.tinNumber)}` : ""}</span><span>${esc(client.address || "No address on file")}${client.mobile ? ` · ${esc(client.mobile)}` : ""}${client.landline ? ` · ${esc(client.landline)}` : ""}</span>`
      : `<span>Add a client to prepare this quotation.</span>`;
    updateQuoteActions();
  }

  /* ---------- Unsaved-draft safety net ----------
     The items on the quotation are kept in this browser (localStorage) as they change, so changing
     modules, a refresh or closing the browser by mistake doesn't lose them. Cleared when saved or reset. */

  const me = window.ColorwaysAuth.session();
  const DRAFT_KEY = `colorways.quotation.draft.${me ? me.id : "guest"}`;
  let draftReady = false;

  function saveDraft() {
    if (!draftReady || editingQuotation || savedQuotationId) return;
    try {
      if (!cart.length) localStorage.removeItem(DRAFT_KEY);
      else localStorage.setItem(DRAFT_KEY, JSON.stringify({
        cart: cart.map((line) => ({ itemId: line.itemId, qty: line.qty })),
        clientId: selectedClientId, wholesale: wholesaleToggle.checked, at: Date.now(),
      }));
    } catch (_) { /* storage full or blocked: the draft just isn't kept */ }
  }

  function clearDraft() {
    try { localStorage.removeItem(DRAFT_KEY); } catch (_) { /* ignore */ }
  }

  function restoreDraft() {
    if (editingQuotation) return;
    let draft;
    try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"); } catch (_) { draft = null; }
    if (!draft || !Array.isArray(draft.cart)) return;
    const lines = draft.cart
      .filter((line) => findProduct(line.itemId))
      .map((line) => ({ itemId: line.itemId, qty: Math.max(1, Math.floor(Number(line.qty) || 1)) }));
    if (!lines.length) { clearDraft(); return; }
    wholesaleToggle.checked = Boolean(draft.wholesale);
    cart = lines;
    if (clients.some((client) => String(client.id) === String(draft.clientId))) selectedClientId = draft.clientId;
    const count = lines.reduce((sum, line) => sum + line.qty, 0);
    toast(`Restored your unsaved quotation (${count} item${count === 1 ? "" : "s"}).`, 4500);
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
            <td><span class="cart-item-name" title="${esc(item.name)}">${esc(item.name)}</span><span class="cart-item-sub">${esc(item.brand || "No brand")} · ${esc(item.uom || "unit")}</span>${Number(item.stock) <= 0 ? `<span class="cart-item-warning">Out of stock — unavailable for new quotations.</span>` : ""}</td>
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
    saveDraft();
  }

  function updateQuoteActions() {
    const hasBlockedOutOfStockItems = cart.some((line) => {
      if (Number(productFor(line)?.stock) > 0) return false;
      return !(editingQuotation?.status === "Ordered"
        && editingQuotation.items.some((item) => String(item.itemId) === String(line.itemId)
          && Number(item.qty) === Number(line.qty)));
    });
    const ready = cart.length > 0 && Boolean(selectedClient()) && !hasBlockedOutOfStockItems;
    $("#preview-quote").disabled = !ready;
    $("#save-quote").disabled = !ready || saving || Boolean(savedQuotationId && !editingQuotation);
    const stockWarning = $("#stock-warning");
    stockWarning.hidden = !hasBlockedOutOfStockItems;
    stockWarning.textContent = hasBlockedOutOfStockItems
      ? "Remove out-of-stock items, or restore the original quantities on an Ordered quotation, before previewing or saving."
      : "";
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
    initialClientValues = Object.fromEntries(CLIENT_FIELDS.map((key) => [key, text(client?.[key])]));
    Object.entries(initialClientValues).forEach(([key, value]) => { clientForm.elements[key].value = value; });
    clientForm.elements.companyCode.value = text(client?.companyCode);
    clientForm.elements.quotationCount.value = String(Number(client?.quotations) || 0);
    clientDialog.showModal();
    clientForm.elements.name.focus();
  }

  async function saveClient(event) {
    event.preventDefault();
    if (!clientForm.reportValidity()) return;
    const values = Object.fromEntries(CLIENT_FIELDS
      .map((key) => [key, text(clientForm.elements[key].value)]));
    const submit = $("#client-submit");
    submit.disabled = true;
    try {
      const saved = editingClientId
        ? (await api.put(`/clients/${editingClientId}`, values)).client
        : (await api.post("/clients", values)).client;
      const at = clients.findIndex((client) => String(client.id) === String(saved.id));
      if (at >= 0) clients[at] = saved;
      else clients.push(saved);
      selectedClientId = saved.id;
      clientDialog.close();
      renderClients();
      toast(editingClientId ? "Client information updated." : "New client added.");
    } catch (error) {
      reportError(error);
      if (error.status === 409) clientForm.elements.company.focus();
    } finally {
      submit.disabled = false;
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
    updateQuoteActions();
    saveDraft();
  }

  function removeSelectedItems() {
    if (!selectedCartIds.size || !canEditDraft()) return;
    cart = cart.filter((line) => !selectedCartIds.has(String(line.itemId)));
    selectedCartIds.clear();
    renderCart();
    toast("Selected quotation items removed.");
  }

  async function resetTransaction() {
    const hasChanges = cart.length > 0 || savedQuotationId;
    if (hasChanges && !await askConfirm({ title: "Start a new quotation?", message: "The current transaction will be cleared.", confirmText: "Start new", danger: true })) return;
    cart = [];
    selectedProductIds.clear();
    selectedCartIds.clear();
    savedQuotationId = null;
    savedQuotation = null;
    editingQuotation = null;
    selectedClientId = clients[0]?.id || "";
    wholesaleToggle.checked = false;
    clearDraft();
    $("#save-note").textContent = "";
    $("#save-quote").innerHTML = `<i data-icon="check" data-size="15"></i> Save quotation`;
    render();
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
      quotationNo: editingQuotation?.quotationNo || "DRAFT",
      id: editingQuotation?.id || "draft",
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
      status: editingQuotation?.status || "Pending",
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
    if (!selectedClient()) {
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
      const draft = makeQuotation();
      const payload = {
        clientId: draft.clientId, wholesale: draft.wholesale,
        items: draft.items.map(({ itemId, name, brand, uom, description, qty, unitPrice }) => ({ itemId, name, brand, uom, description, qty, unitPrice })),
      };
      const wasEditing = Boolean(editingQuotation);
      const quotation = (wasEditing
        ? await api.put(`/quotations/${editingQuotation.id}`, payload)
        : await api.post("/quotations", payload)).quotation;
      savedQuotation = quotation;
      savedQuotationId = quotation.id;
      clearDraft();
      // Stay in edit mode on the saved record so items, presets and pricing remain usable after saving.
      editingQuotation = quotation;
      $("#save-note").textContent = `QT-${quotation.quotationNo} ${wasEditing ? "updated" : "saved"}. Open Saved Quotations to view it.`;
      $("#save-quote").innerHTML = `<i data-icon="check" data-size="15"></i> Save changes`;
      selectedProductIds.clear();
      render();
      toast(`Quotation QT-${quotation.quotationNo} ${wasEditing ? "updated" : "saved"}.`);
    } catch (error) {
      reportError(error);
    } finally {
      saving = false;
      updateQuoteActions();
      app.hydrateIcons($("#save-quote"));
    }
  }

  function footerMarkup() {
    if (!footer || (!footer.text && !footer.pageNumbers)) return "";
    return `<footer class="doc-footer" style="text-align:${esc(footer.align)}">${footer.text ? `<p>${esc(footer.text)}</p>` : ""}${footer.pageNumbers ? "<p>Page 1 of 1</p>" : ""}</footer>`;
  }

  function termsMarkup() {
    return terms.map((term) => `<p>${esc(term)}</p>`).join("");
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
      <img src="Images/colorwaysLogo.jpg" alt="Colorways logo">
      <strong>COLORWAYS OFFICE AND SCHOOL SUPPLIES</strong>
      <address>0521 Arnaldo Highway, Brgy. Santiago, General Trias City, Cavite<br>(046) 4873741 / 09660042202</address>
    </header>
    <section class="quotation-document__recipient"><strong>TO:</strong><strong>${esc(recipientName)}</strong>${designation ? `<span>${esc(designation)}</span><br>` : ""}${company ? `<span>${esc(company)}</span><br>` : ""}<span>${esc(address)}</span>${client?.tinNumber ? `<br><span>TIN: ${esc(client.tinNumber)}</span>` : ""}${contact || client?.landline ? `<br><span>${esc([contact, client?.landline].filter(Boolean).join(" / "))}</span>` : ""}</section>
    <div class="quotation-document__subject"><span>SUBJECT: QUOTATION FOR REQUESTED ITEMS</span><span>Date: ${esc(date)}<br>No.: QT-${esc(quotation.quotationNo)}</span></div>
    <hr class="quotation-document__rule">
    <table class="quotation-document__table"><thead><tr><th>QTY</th><th>UOM</th><th>ITEM</th><th>DESCRIPTION</th><th>UNIT PRICE</th><th>TOTAL PRICE</th></tr></thead><tbody>${rows || `<tr><td colspan="6" class="quotation-document__nothing">No items in this quotation.</td></tr>`}</tbody></table>
    <p class="quotation-document__nothing">**** NOTHING FOLLOWS ****</p>
    <div class="quotation-document__total">TOTAL QUOTED PRICE: &nbsp; ${docMoney(quotation.total)}</div>
    <section class="quotation-document__terms"><strong>TERMS AND CONDITIONS:</strong>${termsMarkup()}</section>
    <section class="quotation-document__signature"><strong>RYUJI S. FLORENDO</strong><span>COLORWAYS OFFICE AND SCHOOL SUPPLIES</span></section>
    <p class="quotation-document__generated">*** THIS IS SYSTEM GENERATED QUOTATION ***</p>${footerMarkup()}`;
  }

  function openPreview() {
    if (!cart.length || !selectedClient()) {
      toast("Add items and select a client before previewing.");
      return;
    }
    const saved = savedQuotationId && !editingQuotation ? savedQuotation : null;
    const quotation = saved || makeQuotation();
    $("#quotation-document").innerHTML = documentMarkup(quotation);
    previewDialog.showModal();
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

  async function savePresetFromDraft(event) {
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
    try {
      const saved = (await api.post("/presets", { name, items: cart.map((line) => ({ itemId: line.itemId, qty: line.qty })) })).preset;
      presets.push(saved);
      renderPresets();
      $("#preset-name").value = "";
      toast(`Preset “${name}” saved.`);
    } catch (error) {
      reportError(error);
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

  async function savePresetEdit() {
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
    try {
      const saved = (await api.put(`/presets/${preset.id}`, { name, items })).preset;
      presets = presets.map((entry) => (entry.id === saved.id ? saved : entry));
      renderPresets();
      presetEditor.hidden = true;
      editingPresetId = null;
      toast("Preset updated.");
    } catch (error) {
      reportError(error);
    }
  }

  async function onPresetClick(event) {
    const button = event.target.closest("[data-preset-action]");
    if (button) {
      const preset = presets.find((entry) => entry.id === button.dataset.id);
      if (!preset) return;
      if (button.dataset.presetAction === "apply") applyPreset(preset);
      if (button.dataset.presetAction === "edit") editPreset(preset);
      if (button.dataset.presetAction === "delete") {
        if (!await askConfirm({ title: "Delete preset?", message: `Delete the “${preset.name}” preset? It will be moved to the Archive.`, confirmText: "Delete", danger: true })) return;
        api.del(`/presets/${preset.id}`).then(() => {
          presets = presets.filter((entry) => entry.id !== preset.id);
          renderPresets();
          if (editingPresetId === preset.id) {
            presetEditor.hidden = true;
            editingPresetId = null;
          }
          toast("Preset deleted.");
        }).catch((error) => reportError(error));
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

      let client = clients.find((record) => String(record.id) === String(quotation.clientId));
      if (!client) {
        client = clients.find((record) => text(record.company).toLowerCase() === text(quotation.company).toLowerCase()
          && text(record.name).toLowerCase() === text(quotation.client).toLowerCase());
      }
      if (!client) {
        client = clients[0] || { id: "" };
        toast("The client on this quotation no longer exists. Choose another client before saving.", 5000);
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
    saveDraft();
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

  /* ---------- Enlarge the quotation table ---------- */

  const quotePanel = $(".quote-panel");
  const enlargeButton = $("#enlarge-quote");

  function setEnlarged(on) {
    quotePanel.classList.toggle("is-enlarged", on);
    document.body.classList.toggle("quote-enlarged", on);
    enlargeButton.setAttribute("aria-pressed", String(on));
    enlargeButton.querySelector("span").textContent = on ? "Shrink" : "Enlarge";
    enlargeButton.querySelector("[data-icon]").innerHTML = app.icon(on ? "shrink" : "expand", 14);
  }

  enlargeButton.addEventListener("click", () => setEnlarged(!quotePanel.classList.contains("is-enlarged")));
  $("#enlarge-back").addEventListener("click", () => setEnlarged(false));
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && quotePanel.classList.contains("is-enlarged") && !document.querySelector("dialog[open]")) setEnlarged(false); });
  document.addEventListener("click", (event) => { if (event.target.matches("body.quote-enlarged") ) setEnlarged(false); });

  /* ---------- Download the quotation as a PDF ---------- */

  $("#download-quote").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      if (savedQuotationId && !editingQuotation) {
        await api.download("GET", `/quotations/${savedQuotationId}/pdf`, undefined, "quotation.pdf");
      } else {
        const draft = makeQuotation();
        await api.download("POST", "/quotations/pdf", {
          quotationId: editingQuotation?.id || "",
          clientId: draft.clientId, wholesale: draft.wholesale, quotationNo: editingQuotation?.quotationNo || "",
          items: draft.items.map(({ itemId, name, brand, uom, description, qty, unitPrice }) => ({ itemId, name, brand, uom, description, qty, unitPrice })),
        }, "quotation.pdf");
      }
      toast("Quotation downloaded.");
    } catch (error) {
      reportError(error);
    } finally {
      button.disabled = false;
    }
  });
  $("#save-quote").addEventListener("click", saveQuotation);
  $("#preview-quote").addEventListener("click", openPreview);
  $("#manage-presets").addEventListener("click", () => {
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

  async function load() {
    productGrid.innerHTML = `<div class="catalog-empty"><strong>Loading products…</strong></div>`;
    try {
      const [inv, cl, pr, ft, tm] = await Promise.all([
        api.get("/inventory"), api.get("/clients"), api.get("/presets"), api.get("/settings/footer"), api.get("/settings/terms"),
      ]);
      inventory = inv.items;
      clients = cl.clients;
      presets = pr.presets;
      footer = ft.footer;
      terms = Array.isArray(tm.terms) && tm.terms.length ? tm.terms : DEFAULT_TERMS;
      selectedClientId = clients[0]?.id || "";
    } catch (error) {
      reportError(error);
    }
    restoreQuotationForEdit();
    restoreDraft();
    draftReady = true;
    initFilters();
    render();
  }

  render();
  load();
})();