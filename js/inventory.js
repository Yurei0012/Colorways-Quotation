(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return;
  const { $, $$, icon, escapeHtml, toast, fieldError, api, reportError, confirm: askConfirm } = app;
  let notificationTarget = app.takeNotificationTarget(["inventory", "supplier", "category"]);

  const LOW_STOCK_LIMIT = 8;
  const IMAGE_DIR = "Images/inventory/";
  const FALLBACK_IMAGE = `${IMAGE_DIR}placeholder.svg`;
  const UNITS = ["pc", "box", "ream", "pack", "roll", "bottle", "set"];
  const ADD_SUPPLIER = "__add_supplier__";
  const ADD_CATEGORY = "__add_category__";
  const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
  const IMAGE_EDGE = 256;
  const STATUS_LABELS = { in: "In Stock", low: "Low Stock", out: "Out of Stock" };

  const GLYPHS = {
    stack: '<path d="m12 3 9 4.5-9 4.5-9-4.5z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
    up: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
    down: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
    pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    reorder: '<path d="m21 16-4 4-4-4"/><path d="M17 20V4"/><path d="m3 8 4-4 4 4"/><path d="M7 4v16"/>',
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    peso: '<path d="M7 4v16"/><path d="M7 4h6a4.5 4.5 0 0 1 0 9H7"/><path d="M4 8.5h13"/><path d="M4 12h13"/>',
    trend: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
  };

  const glyph = (name, size = 16) => {
    if (!GLYPHS[name]) return icon(name, size);
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${GLYPHS[name]}</svg>`;
  };

  const number = (value) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };

  const normaliseItem = (raw) => ({
    id: String(raw && raw.id ? raw.id : ""),
    version: Number(raw && raw.version) || 0,
    name: String((raw && raw.name) || "Untitled item"),
    brand: String((raw && raw.brand) || ""),
    sku: String((raw && raw.sku) || ""),
    category: String((raw && raw.category) || "Uncategorized"),
    supplier: String((raw && raw.supplier) || ""),
    stock: Math.floor(number(raw && raw.stock)),
    uom: String((raw && raw.uom) || "pc"),
    supplierPrice: number(raw && raw.supplierPrice),
    retailPrice: number(raw && raw.retailPrice),
    wholesalePrice: number(raw && raw.wholesalePrice),
    specialPrice: number(raw && raw.specialPrice),
    retailMarkup: raw && Number.isFinite(Number(raw.retailMarkup)) ? number(raw.retailMarkup) : (number(raw && raw.supplierPrice) > 0 ? Math.max(0, (number(raw && raw.retailPrice) / number(raw && raw.supplierPrice) - 1) * 100) : 10),
    wholesaleMarkup: raw && Number.isFinite(Number(raw.wholesaleMarkup)) ? number(raw.wholesaleMarkup) : (number(raw && raw.supplierPrice) > 0 ? Math.max(0, (number(raw && raw.wholesalePrice) / number(raw && raw.supplierPrice) - 1) * 100) : 5),
    specialMarkup: raw && Number.isFinite(Number(raw.specialMarkup)) ? number(raw.specialMarkup) : (number(raw && raw.supplierPrice) > 0 ? Math.max(0, (number(raw && raw.specialPrice) / number(raw && raw.supplierPrice) - 1) * 100) : 2),
    supplierLink: String((raw && raw.supplierLink) || ""),
    threshold: Math.floor(number(raw && raw.threshold !== undefined ? raw.threshold : LOW_STOCK_LIMIT)),
    notes: String((raw && raw.notes) || ""),
    image: String((raw && raw.image) || ""),
  });

  // Both lists come from the server (MySQL). They are filled in by load() at the bottom of this file.
  let items = [];
  let suppliers = [];
  let savedCategories = [];
  let loaded = false;
  let loading = false;
  const selectedIds = new Set();

  const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

  const state = { query: "", category: "all", supplier: "all", stock: "all", page: 1, size: 10 };

  const statusOf = (item) => (item.stock <= 0 ? "out" : item.stock <= (Number.isFinite(item.threshold) ? item.threshold : LOW_STOCK_LIMIT) ? "low" : "in");
  const peso = (value) => `₱${Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  // Which product picture fits which item. First matching keyword wins.
  const IMAGE_RULES = [
    { file: "bond-paper.svg", words: ["bond", "paper", "a4", "ream", "copy paper", "long bond", "short bond"] },
    { file: "gel-pen.svg", words: ["gel pen", "pen", "ballpen", "ballpoint", "marker", "highlighter", "sign pen"] },
    { file: "pencils.svg", words: ["pencil", "mongol", "crayon", "colored pencil"] },
    { file: "ink-bottle.svg", words: ["ink", "toner", "cartridge", "epson", "canon ink"] },
    { file: "label-tape.svg", words: ["label", "tze", "sticker", "brother"] },
    { file: "packaging-tape.svg", words: ["tape", "packaging", "masking", "scotch", "cellophane"] },
    { file: "folder.svg", words: ["folder", "file", "envelope", "binder", "clearbook", "clear book", "filing"] },
    { file: "stapler.svg", words: ["stapler", "staple", "puncher", "clip", "fastener", "office supplies"] },
  ];

  function suggestImage(name, category) {
    const text = `${name || ""} ${category || ""}`.toLowerCase();
    if (!text.trim()) return "";
    // Name is checked first so e.g. "Packaging Tape" beats a "Writing" category.
    const byName = IMAGE_RULES.find((rule) => rule.words.some((w) => String(name || "").toLowerCase().includes(w)));
    const hit = byName || IMAGE_RULES.find((rule) => rule.words.some((w) => text.includes(w)));
    return hit ? `${IMAGE_DIR}${hit.file}` : "";
  }

  const isBuiltInImage = (src) => typeof src === "string" && src.startsWith(IMAGE_DIR);
  const imageOf = (item) => (item.image || "").replace(/^\.\.\//, "") || suggestImage(item.name, item.category) || FALLBACK_IMAGE;
  const stockText = (item) => `${item.stock} ${item.uom}`;
  const findItem = (id) => items.find((item) => item.id === id);

  const rows = $("#inv-rows");
  const searchBox = $("#inv-search");
  const categoryFilter = $("#filter-category");
  const supplierFilter = $("#filter-supplier");
  const stockFilter = $("#filter-stock");
  const pageSize = $("#page-size");
  const pagerPages = $("#pager-pages");
  const reorderMenu = $("#reorder-menu");
  const itemDialog = $("#item-dialog");
  const itemForm = $("#item-form");
  const viewDialog = $("#view-dialog");
  const supplierDialog = $("#supplier-dialog");
  const supplierForm = $("#supplier-form");
  const supplierInput = $("#supplier-name");
  const deleteDialog = $("#delete-dialog");

  const fields = {
    name: $("#f-name"),
    brand: $("#f-brand"),
    sku: $("#f-sku"),
    category: $("#f-category"),
    supplier: $("#f-supplier"),
    stock: $("#f-stock"),
    uom: $("#f-uom"),
    supplierPrice: $("#f-supplier-price"),
    retailPrice: $("#f-retail-price"),
    wholesalePrice: $("#f-wholesale-price"),
    specialPrice: $("#f-special-price"),
    retailMarkup: $("#f-retail-markup"),
    wholesaleMarkup: $("#f-wholesale-markup"),
    specialMarkup: $("#f-special-markup"),
    supplierLink: $("#f-supplier-link"),
    threshold: $("#f-threshold"),
    notes: $("#f-notes"),
  };

  [fields.name, fields.brand].forEach((input) => {
    input.addEventListener("input", () => {
      const cursor = input.selectionStart;
      const value = input.value;
      const cleaned = value.replace(/[^\p{L}\p{N} -]/gu, "");
      if (cleaned !== value) {
        const cleanedCursor = value.slice(0, cursor).replace(/[^\p{L}\p{N} -]/gu, "").length;
        input.value = cleaned;
        input.setSelectionRange(cleanedCursor, cleanedCursor);
      }
    });
  });

  function matches(item) {
    const q = state.query.trim().toLowerCase();
    if (q && ![item.name, item.brand, item.sku, item.category, item.supplier].some((text) => text.toLowerCase().includes(q))) return false;
    if (state.category !== "all" && !sameName(item.category, state.category)) return false;
    if (state.supplier !== "all" && !sameName(item.supplier, state.supplier)) return false;
    if (state.stock !== "all" && statusOf(item) !== state.stock) return false;
    return true;
  }

  const visible = () => items.filter(matches);

  function renderStats() {
    const low = items.filter((item) => statusOf(item) === "low").length;
    const out = items.filter((item) => statusOf(item) === "out");
    const inStock = items.length - out.length;
    const value = Math.round(items.reduce((sum, item) => sum + item.stock * item.supplierPrice, 0) * 100) / 100;

    $("#stat-items").textContent = String(items.length);
    $("#stat-items-note").innerHTML = `${glyph("trend", 14)} ${inStock} ${inStock === 1 ? "item" : "items"} currently in stock`;
    $("#stat-low").textContent = String(low);
    $("#stat-low-note").textContent = "At or below each item's alert threshold";
    $("#stat-out").textContent = String(out.length);
    $("#stat-out-note").textContent = out.length === 0
      ? "No items need restocking"
      : out.length === 1
        ? `${out[0].name} needs restocking`
        : `${out.length} items need restocking`;
    $("#stat-value").textContent = peso(value);
  }

  function rowHtml(item) {
    const status = statusOf(item);
    const name = escapeHtml(item.name);
    return `
      <tr data-id="${escapeHtml(item.id)}">
        <td class="col-center select-col"><input type="checkbox" data-select-id="${escapeHtml(item.id)}" aria-label="Select ${name}"${selectedIds.has(String(item.id)) ? " checked" : ""}></td>
        <td>
          <div class="product">
            <span class="thumb"><img src="${escapeHtml(imageOf(item))}" alt="" loading="lazy"></span>
            <span class="product__text">
              <span class="product__name">${name}</span>
              <span class="product__brand">${escapeHtml(item.brand)}</span>
            </span>
          </div>
        </td>
        <td>${escapeHtml(item.sku)}</td>
        <td>${escapeHtml(item.category)}</td>
        <td>${escapeHtml(item.supplier)}</td>
        <td><span class="stock stock--${status}">${escapeHtml(stockText(item))}</span></td>
        <td>${peso(item.supplierPrice)}</td>
        <td>${peso(item.retailPrice)}</td>
        <td>${peso(item.wholesalePrice)}</td>
        <td>${peso(item.specialPrice)}</td>
        <td><span class="status status--${status}">${STATUS_LABELS[status]}</span></td>
        <td>
          <div class="inv-actions">
            <button class="act" type="button" data-action="view" aria-label="View item ${name}">${glyph("eye", 15)}</button>
            <button class="act" type="button" data-action="edit" aria-label="Edit item ${name}">${glyph("pencil", 15)}</button>
            <button class="act" type="button" data-action="reorder" aria-haspopup="menu" aria-expanded="false" aria-label="Change position of ${name}">${glyph("reorder", 15)}</button>
            <button class="act act--delete" type="button" data-action="delete" aria-label="Delete item ${name}">${glyph("trash", 15)}</button>
          </div>
        </td>
      </tr>`;
  }

  function pageNumbers(current, total) {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const pages = new Set([1, total, current - 1, current, current + 1]);
    if (current <= 3) [2, 3, 4].forEach((p) => pages.add(p));
    if (current >= total - 2) [total - 1, total - 2, total - 3].forEach((p) => pages.add(p));
    const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
    const out = [];
    sorted.forEach((p, i) => {
      if (i && p - sorted[i - 1] > 1) out.push("gap");
      out.push(p);
    });
    return out;
  }

  function renderPager(total, pages, from, to) {
    $("#inv-count").textContent = `All inventory · ${items.length} ${items.length === 1 ? "item" : "items"}${total !== items.length ? ` (${total} shown)` : ""}`;
    $("#pager-summary").textContent = total
      ? `Showing ${from}–${to} of ${total} ${total === 1 ? "item" : "items"} · Prices in ₱ per unit, excluding tax`
      : "Showing 0 items · Prices in ₱ per unit, excluding tax";

    const buttons = [
      `<button class="page-btn" type="button" data-page="prev" aria-label="Previous page"${state.page <= 1 ? " disabled" : ""}>${glyph("left", 14)}</button>`,
      ...pageNumbers(state.page, pages).map((p) => p === "gap"
        ? '<span aria-hidden="true">…</span>'
        : `<button class="page-btn${p === state.page ? " is-current" : ""}" type="button" data-page="${p}"${p === state.page ? ' aria-current="page"' : ""} aria-label="Page ${p}">${p}</button>`),
      `<button class="page-btn" type="button" data-page="next" aria-label="Next page"${state.page >= pages ? " disabled" : ""}>${glyph("right", 14)}</button>`,
    ];
    pagerPages.innerHTML = buttons.join("");
  }

  function renderTable() {
    const list = visible();
    const pages = Math.max(1, Math.ceil(list.length / state.size));
    state.page = Math.min(Math.max(1, state.page), pages);
    const start = (state.page - 1) * state.size;
    const slice = list.slice(start, start + state.size);

    if (slice.length) {
      rows.innerHTML = slice.map(rowHtml).join("");
    } else {
      const text = !loaded
        ? "Loading inventory…"
        : items.length
        ? "No items match the current search or filters."
        : "No inventory items yet. Use Add Item to create one.";
      rows.innerHTML = `<tr><td class="empty" colspan="12">${escapeHtml(text)}</td></tr>`;
    }

    renderPager(list.length, pages, slice.length ? start + 1 : 0, start + slice.length);
    syncSelection();
  }

  function syncSelection() {
    const filteredIds = visible().map((item) => String(item.id));
    const selected = filteredIds.filter((id) => selectedIds.has(id)).length;
    const selectAll = $("#inv-select-all");
    selectAll.checked = filteredIds.length > 0 && selected === filteredIds.length;
    selectAll.indeterminate = selected > 0 && selected < filteredIds.length;
    $("#inv-selected-count").textContent = `${selectedIds.size} selected`;
    const hasSelection = selectedIds.size > 0;
    $("#inv-deselect-all").disabled = !hasSelection;
    $("#inv-bulk-delete").disabled = !hasSelection;
  }

  function fillSelect(select, options, selected) {
    select.innerHTML = options.map(({ value, label }) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join("");
    if (options.some((option) => option.value === selected)) select.value = selected;
  }

  function renderSupplierControls() {
    fillSelect(
      supplierFilter,
      [{ value: "all", label: "All suppliers" }, ...suppliers.map((supplier) => ({ value: supplier.name, label: supplier.name }))],
      state.supplier,
    );
    if (supplierFilter.value !== state.supplier) state.supplier = supplierFilter.value;

    const previous = fields.supplier.value;
    fillSelect(
      fields.supplier,
      [
        { value: "", label: "Select supplier" },
        ...suppliers.map((supplier) => ({ value: supplier.name, label: supplier.name })),
        { value: ADD_SUPPLIER, label: "+ Add new supplier" },
      ],
      previous,
    );
  }

  function categoryEntries() {
    const categoryMap = new Map();
    const add = (value, id = "") => {
      const name = String(value || "").trim();
      const key = name.toLowerCase();
      if (!name) return;
      const current = categoryMap.get(key);
      if (!current || (id && !current.id)) categoryMap.set(key, { name, id });
    };

    savedCategories.forEach((category) => add(category.name, category.id));
    items.forEach((item) => add(item.category));

    return [...categoryMap.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  }

  function renderCategories() {
    const categories = categoryEntries();

    fillSelect(categoryFilter, [
      { value: "all", label: "All categories" },
      ...categories.map(({ name }) => ({ value: name, label: name })),
    ], state.category);
    if (categoryFilter.value !== state.category) state.category = categoryFilter.value;

    const selectedCategory = fields.category.value;
    fillSelect(fields.category, [
      { value: "", label: "Select category" },
      ...categories.map(({ name }) => ({ value: name, label: name })),
      { value: ADD_CATEGORY, label: "+ Add new category" },
    ], selectedCategory);
  }

  function renderAll() {
    renderStats();
    renderCategories();
    renderTable();
  }

  searchBox.addEventListener("input", () => {
    state.query = searchBox.value;
    state.page = 1;
    closeReorder();
    renderTable();
  });

  supplierFilter.addEventListener("change", () => {
    state.supplier = supplierFilter.value;
    state.page = 1;
    closeReorder();
    renderTable();
  });

  categoryFilter.addEventListener("change", () => {
    state.category = categoryFilter.value;
    state.page = 1;
    closeReorder();
    renderTable();
  });

  stockFilter.addEventListener("change", () => {
    state.stock = stockFilter.value;
    state.page = 1;
    closeReorder();
    renderTable();
  });

  pageSize.addEventListener("change", () => {
    state.size = Number(pageSize.value) || 10;
    state.page = 1;
    closeReorder();
    renderTable();
  });

  pagerPages.addEventListener("click", (event) => {
    const button = event.target.closest("[data-page]");
    if (!button || button.disabled) return;
    const target = button.dataset.page;
    state.page = target === "prev" ? state.page - 1 : target === "next" ? state.page + 1 : Number(target);
    closeReorder();
    renderTable();
  });

  let menuItemId = null;

  function closeReorder() {
    if (!menuItemId) return;
    const trigger = rows.querySelector(`tr[data-id="${CSS.escape(menuItemId)}"] [data-action="reorder"]`);
    if (trigger) trigger.setAttribute("aria-expanded", "false");
    reorderMenu.hidden = true;
    menuItemId = null;
  }

  function placeMenu(trigger) {
    const rect = trigger.getBoundingClientRect();
    const width = reorderMenu.offsetWidth;
    const height = reorderMenu.offsetHeight;
    const below = window.innerHeight - rect.bottom >= height + 12;
    const top = below ? rect.bottom + 6 : Math.max(8, rect.top - height - 6);
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    reorderMenu.style.top = `${Math.round(top)}px`;
    reorderMenu.style.left = `${Math.round(left)}px`;
  }

  function openReorder(trigger, id) {
    const list = visible();
    const at = list.findIndex((item) => item.id === id);
    if (at < 0) return;
    menuItemId = id;
    $('[data-move="up"]', reorderMenu).disabled = at === 0;
    $('[data-move="down"]', reorderMenu).disabled = at === list.length - 1;
    trigger.setAttribute("aria-expanded", "true");
    reorderMenu.hidden = false;
    placeMenu(trigger);
    const first = $("button:not(:disabled)", reorderMenu);
    if (first) first.focus();
  }

  async function moveItem(id, direction) {
    const list = visible();
    const at = list.findIndex((item) => item.id === id);
    const neighbour = list[at + direction];
    if (at < 0 || !neighbour) return;

    try {
      await api.post(`/inventory/${id}/move`, { neighborId: neighbour.id });
    } catch (error) {
      reportError(error);
      return;
    }
    const from = items.indexOf(list[at]);
    const to = items.indexOf(neighbour);
    [items[from], items[to]] = [items[to], items[from]];

    const moved = findItem(id);
    const position = visible().indexOf(moved);
    state.page = Math.floor(position / state.size) + 1;
    renderTable();
    const trigger = rows.querySelector(`tr[data-id="${CSS.escape(id)}"] [data-action="reorder"]`);
    if (trigger) trigger.focus();
    toast(`${moved.name} moved ${direction < 0 ? "up" : "down"}.`);
  }

  reorderMenu.addEventListener("click", (event) => {
    const button = event.target.closest("[data-move]");
    if (!button || button.disabled || !menuItemId) return;
    const id = menuItemId;
    closeReorder();
    moveItem(id, button.dataset.move === "up" ? -1 : 1);
  });

  reorderMenu.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !menuItemId) return;
    const trigger = rows.querySelector(`tr[data-id="${CSS.escape(menuItemId)}"] [data-action="reorder"]`);
    closeReorder();
    if (trigger) trigger.focus();
  });

  document.addEventListener("click", (event) => {
    if (menuItemId && !reorderMenu.contains(event.target) && !event.target.closest('[data-action="reorder"]')) closeReorder();
  });

  window.addEventListener("resize", closeReorder);
  window.addEventListener("scroll", closeReorder, true);

  rows.addEventListener("click", (event) => {
    const checkbox = event.target.closest("[data-select-id]");
    if (checkbox) {
      event.stopPropagation();
      if (checkbox.checked) selectedIds.add(String(checkbox.dataset.selectId));
      else selectedIds.delete(String(checkbox.dataset.selectId));
      syncSelection();
      return;
    }
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const id = button.closest("tr").dataset.id;
    const item = findItem(id);
    if (!item) return;

    switch (button.dataset.action) {
      case "view":
        closeReorder();
        openView(item);
        break;
      case "edit":
        closeReorder();
        openItemDialog(item);
        break;
      case "reorder":
        if (menuItemId === id) closeReorder();
        else {
          closeReorder();
          openReorder(button, id);
        }
        break;
      case "delete":
        closeReorder();
        openDelete(item);
        break;
    }
  });

  $("#inv-select-all").addEventListener("change", (event) => {
    visible().forEach((item) => {
      if (event.target.checked) selectedIds.add(String(item.id));
      else selectedIds.delete(String(item.id));
    });
    renderTable();
  });

  $("#inv-deselect-all").addEventListener("click", () => {
    selectedIds.clear();
    renderTable();
  });

  $("#inv-bulk-delete").addEventListener("click", async () => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const confirmed = await askConfirm({
      title: "Archive selected items?",
      message: `Archive ${ids.length} selected inventory ${ids.length === 1 ? "item" : "items"}?`,
      confirmText: "Archive",
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.post("/bulk", { operation: "inventory_delete", ids });
    } catch (error) {
      reportError(error);
      return;
    }
    selectedIds.clear();
    items = items.filter((item) => !ids.includes(String(item.id)));
    renderAll();
    toast(`${ids.length} inventory ${ids.length === 1 ? "item" : "items"} moved to the Archive.`);
  });

  document.addEventListener("error", (event) => {
    const img = event.target;
    if (img instanceof HTMLImageElement && !img.src.endsWith("placeholder.svg")) img.src = FALLBACK_IMAGE;
  }, true);

  function openView(item) {
    const status = statusOf(item);
    $("#view-image").src = imageOf(item);
    $("#view-title").textContent = item.name;
    $("#view-brand").textContent = item.brand || "No brand";
    const badge = $("#view-status");
    badge.className = `status status--${status}`;
    badge.textContent = STATUS_LABELS[status];

    const details = [
      ["SKU / Item code", item.sku],
      ["Category", item.category],
      ["Supplier", item.supplier || "—"],
      ["Current stock", stockText(item)],
      ["Supplier price", `${peso(item.supplierPrice)} per ${item.uom}`],
      ["Retail price", `${peso(item.retailPrice)} per ${item.uom}`],
      ["Wholesale price", `${peso(item.wholesalePrice)} per ${item.uom}`],
      ["Special price", `${peso(item.specialPrice)} per ${item.uom}`],
      ["Retail markup", `${Number(item.retailMarkup || 0).toFixed(2).replace(/\.00$/, "")}%`],
      ["Wholesale markup", `${Number(item.wholesaleMarkup || 0).toFixed(2).replace(/\.00$/, "")}%`],
      ["Special markup", `${Number(item.specialMarkup || 0).toFixed(2).replace(/\.00$/, "")}%`],
      ["Low stock alert threshold", `${item.threshold} ${item.uom}`],
      ...(item.supplierLink ? [["Supplier product link", item.supplierLink]] : []),
      ...(item.notes ? [["Notes", item.notes]] : []),
      ["Stock value", peso(item.stock * item.supplierPrice)],
    ];
    $("#view-details").innerHTML = details.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join("");
    viewDialog.showModal();
  }

  let pendingDelete = null;

  function openDelete(item) {
    pendingDelete = item.id;
    $("#delete-text").textContent = `${item.name} (${item.sku}) will be moved to the Archive. An administrator can restore it or delete it permanently.`;
    deleteDialog.showModal();
  }

  $("#confirm-delete").addEventListener("click", async () => {
    const item = findItem(pendingDelete);
    pendingDelete = null;
    deleteDialog.close();
    if (!item) return;

    try {
      await api.del(`/inventory/${item.id}`);
    } catch (error) {
      reportError(error);
      return;
    }
    items.splice(items.indexOf(item), 1);
    renderAll();
    toast(`${item.name} was moved to the Archive.`);
  });

  let editingId = null;
  let pendingImage = "";
  let supplierBefore = "";
  let categoryBefore = "";
  let savingItem = false;
  let submitKey = "";

  const imagePreview = $("#item-image-preview");
  const imageInput = $("#item-image");
  const imageError = $("#item-image-error");
  const itemMessage = $("#item-message");

  // pendingImage only holds a picture the person uploaded; otherwise the picture follows the item.
  function currentImage() {
    return pendingImage || suggestImage(fields.name.value, fields.category.value) || FALLBACK_IMAGE;
  }

  function showImage() {
    imagePreview.src = currentImage();
    $("#item-image-clear").disabled = !pendingImage;
    $("#item-image-hint").textContent = pendingImage
      ? "Using your uploaded image."
      : "The image follows the item name. Upload your own to override it.";
  }

  function showImageError(text) {
    imageError.textContent = text;
    imageError.hidden = !text;
  }

  function clearItemErrors() {
    Object.values(fields).forEach((input) => fieldError(input, ""));
    showImageError("");
    itemMessage.hidden = true;
    itemMessage.textContent = "";
  }

  function openItemDialog(item) {
    editingId = item ? item.id : null;
    submitKey = "";
    itemForm.reset();
    clearItemErrors();
    renderSupplierControls();
    renderCategories();
    fillSelect(fields.uom, UNITS.map((unit) => ({ value: unit, label: unit })), "pc");

    $("#item-title").textContent = item ? "Edit Item" : "Add Item";
    $("#item-lead").textContent = item ? `${item.name} · ${item.sku}` : "Enter the details of the new inventory item.";
    $("#item-save").textContent = item ? "Save Changes" : "Save Item";

    if (item) {
      if (!UNITS.includes(item.uom)) fillSelect(fields.uom, [...UNITS, item.uom].map((unit) => ({ value: unit, label: unit })), item.uom);
      fields.name.value = item.name;
      fields.brand.value = item.brand;
      fields.sku.value = item.sku;
      fields.category.value = item.category;
      fields.supplier.value = item.supplier;
      fields.stock.value = String(item.stock);
      fields.uom.value = item.uom;
      fields.supplierPrice.value = String(item.supplierPrice);
      fields.retailPrice.value = String(item.retailPrice);
      fields.wholesalePrice.value = String(item.wholesalePrice);
      fields.specialPrice.value = String(item.specialPrice);
      fields.retailMarkup.value = String(Math.round(item.retailMarkup * 100) / 100);
      fields.wholesaleMarkup.value = String(Math.round(item.wholesaleMarkup * 100) / 100);
      fields.specialMarkup.value = String(Math.round(item.specialMarkup * 100) / 100);
      fields.supplierLink.value = item.supplierLink;
      fields.threshold.value = String(item.threshold);
      fields.notes.value = item.notes;
      pendingImage = item.image && !isBuiltInImage(item.image) ? item.image : "";
      // show the prices exactly as saved (a hand-typed price can differ by a cent from the markup maths)
      fields.retailPrice.value = item.retailPrice.toFixed(2);
      fields.wholesalePrice.value = item.wholesalePrice.toFixed(2);
      fields.specialPrice.value = item.specialPrice.toFixed(2);
      [fields.retailPrice, fields.wholesalePrice, fields.specialPrice].forEach((input) => { delete input.dataset.manual; });
    } else {
      fields.sku.value = "";
      fields.retailMarkup.value = "10";
      fields.wholesaleMarkup.value = "5";
      fields.specialMarkup.value = "2";
      fields.threshold.value = String(LOW_STOCK_LIMIT);
      pendingImage = "";
      updateCalculatedPrices();
    }

    supplierBefore = fields.supplier.value;
    categoryBefore = fields.category.value;
    showImage();
    itemDialog.showModal();
    if (!item) previewSku();
    fields.name.focus();
  }

  function previewSku() {
    const category = fields.category.value;
    if (!category || category === ADD_CATEGORY) {
      fields.sku.value = "";
      return;
    }
    api.get(`/inventory/next-sku?category=${encodeURIComponent(category)}`)
      .then((data) => {
        if (fields.category.value === category) fields.sku.value = data.sku;
      })
      .catch(() => {});
  }

  $("#add-item").addEventListener("click", () => openItemDialog(null));

  function resizeImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, IMAGE_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, width, height);
        context.drawImage(img, 0, 0, width, height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("unreadable"));
      };
      img.src = url;
    });
  }

  $("#item-image-pick").addEventListener("click", () => imageInput.click());

  $("#item-image-clear").addEventListener("click", () => {
    pendingImage = "";
    imageInput.value = "";
    showImageError("");
    showImage();
  });

  imageInput.addEventListener("change", async () => {
    const file = imageInput.files && imageInput.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showImageError("Choose an image file (PNG, JPG, WebP or SVG).");
      imageInput.value = "";
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      showImageError("That image is larger than 8 MB.");
      imageInput.value = "";
      return;
    }
    try {
      pendingImage = await resizeImage(file);
      showImageError("");
      showImage();
    } catch (_) {
      showImageError("That image couldn't be read. Try another file.");
    }
    imageInput.value = "";
  });

  Object.values(fields).forEach((input) => {
    input.addEventListener("input", () => fieldError(input, ""));
  });

  [fields.name, fields.category].forEach((input) => {
    input.addEventListener("input", () => {
      if (!pendingImage) showImage();
    });
  });

  fields.supplier.addEventListener("change", () => {
    if (fields.supplier.value === ADD_SUPPLIER) {
      fields.supplier.value = supplierBefore;
      openSupplierDialog();
      return;
    }
    supplierBefore = fields.supplier.value;
    fieldError(fields.supplier, "");
  });

  fields.category.addEventListener("change", () => {
    if (fields.category.value === ADD_CATEGORY) {
      fields.category.value = categoryBefore;
      openCategoryDialog("item");
      showImage();
      return;
    }
    categoryBefore = fields.category.value;
    fieldError(fields.category, "");
    const editing = editingId ? findItem(editingId) : null;
    if (editing && fields.category.value === editing.category) fields.sku.value = editing.sku;
    else previewSku();
  });

  const parseNumber = (input) => (input.value.trim() === "" ? NaN : Number(input.value));
  const roundedPrice = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

  const PRICE_PAIRS = () => [
    [fields.retailMarkup, fields.retailPrice],
    [fields.wholesaleMarkup, fields.wholesalePrice],
    [fields.specialMarkup, fields.specialPrice],
  ];

  // Recalculates the selling prices from the markups. The price boxes are number inputs, so they
  // must receive a plain number ("12.50"), not a formatted peso string — otherwise they stay blank.
  function updateCalculatedPrices(onlyMarkup) {
    const supplierPrice = parseNumber(fields.supplierPrice);
    PRICE_PAIRS().forEach(([markupField, priceField]) => {
      if (onlyMarkup && markupField !== onlyMarkup) return;
      delete priceField.dataset.manual;
      const markup = parseNumber(markupField);
      priceField.value = Number.isFinite(supplierPrice) && supplierPrice >= 0 && Number.isFinite(markup) && markup >= 0
        ? roundedPrice(supplierPrice * (1 + markup / 100)).toFixed(2)
        : "";
    });
  }

  // Typing a selling price by hand works backwards to the markup, and the typed price is what gets saved.
  PRICE_PAIRS().forEach(([markupField, priceField]) => {
    markupField.addEventListener("keydown", (event) => {
      if (event.key === "e" || event.key === "E") event.preventDefault();
    });
    priceField.addEventListener("input", () => {
      const supplierPrice = parseNumber(fields.supplierPrice);
      const price = parseNumber(priceField);
      if (!Number.isFinite(price) || price < 0) { delete priceField.dataset.manual; return; }
      priceField.dataset.manual = "1";
      if (Number.isFinite(supplierPrice) && supplierPrice > 0) {
        markupField.value = String(Math.round((price / supplierPrice - 1) * 10000) / 100);
      }
    });
    markupField.addEventListener("input", () => updateCalculatedPrices(markupField));
  });
  fields.supplierPrice.addEventListener("input", () => updateCalculatedPrices());

  function validateItem() {
    const values = {
      name: fields.name.value.trim(),
      brand: fields.brand.value.trim(),
      sku: fields.sku.value.trim(),
      category: fields.category.value.trim() || "Uncategorized",
      supplier: fields.supplier.value,
      uom: fields.uom.value,
      stock: parseNumber(fields.stock),
      supplierPrice: parseNumber(fields.supplierPrice),
      retailPrice: parseNumber(fields.retailPrice),
      wholesalePrice: parseNumber(fields.wholesalePrice),
      specialPrice: parseNumber(fields.specialPrice),
      retailMarkup: parseNumber(fields.retailMarkup),
      wholesaleMarkup: parseNumber(fields.wholesaleMarkup),
      specialMarkup: parseNumber(fields.specialMarkup),
      supplierLink: fields.supplierLink.value.trim(),
      threshold: parseNumber(fields.threshold),
      notes: fields.notes.value.trim(),
    };

    const problems = [];
    const flag = (input, text) => problems.push([input, text]);

    if (!values.name) flag(fields.name, "Enter the item name.");
    if (!fields.category.value) flag(fields.category, "Choose a category or add a new one.");
    if (!values.supplier || values.supplier === ADD_SUPPLIER) flag(fields.supplier, "Choose a supplier.");
    if (!Number.isInteger(values.stock) || values.stock < 0) flag(fields.stock, "Enter a whole number, 0 or more.");
    if (!values.uom) flag(fields.uom, "Choose a unit.");
    if (!Number.isFinite(values.threshold) || !Number.isInteger(values.threshold) || values.threshold < 0) flag(fields.threshold, "Enter a whole-number threshold, 0 or more.");
    [["supplierPrice", "Supplier price"], ["retailMarkup", "Retail markup"], ["wholesaleMarkup", "Wholesale markup"], ["specialMarkup", "Special markup"]].forEach(([key, label]) => {
      if (!Number.isFinite(values[key]) || values[key] < 0 || values[key] > 10000) flag(fields[key], `Enter a ${label.toLowerCase()} from 0 to 10000.`);
    });
    if (values.supplierLink && !/^https?:\/\//i.test(values.supplierLink)) flag(fields.supplierLink, "Enter a valid link beginning with http:// or https://.");

    Object.values(fields).forEach((input) => fieldError(input, ""));
    problems.forEach(([input, text]) => fieldError(input, text));
    if (problems.length) {
      problems[0][0].focus();
      return null;
    }

    values.supplierPrice = roundedPrice(values.supplierPrice);
    [["retail", fields.retailPrice], ["wholesale", fields.wholesalePrice], ["special", fields.specialPrice]].forEach(([key, input]) => {
      const manual = input.dataset.manual === "1" && Number.isFinite(values[`${key}Price`]) && values[`${key}Price`] >= 0;
      values[`${key}PriceManual`] = manual;
      values[`${key}Price`] = manual
        ? roundedPrice(values[`${key}Price`])
        : roundedPrice(values.supplierPrice * (1 + values[`${key}Markup`] / 100));
    });
    // Item codes are automatic: a new item gets its code from the server when it is saved.
    if (!editingId) values.sku = "";
    return values;
  }

  itemForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (savingItem) return;
    const values = validateItem();
    if (!values) return;

    savingItem = true;
    $("#item-save").disabled = true;
    itemMessage.hidden = true;

    const editing = editingId ? findItem(editingId) : null;
    const payload = {
      ...values,
      image: pendingImage || suggestImage(values.name, values.category),
      ...(editing ? { version: editing.version } : {}),
    };
    let record;

    try {
      if (editing) {
        record = normaliseItem((await api.put(`/inventory/${editing.id}`, payload)).item);
        items[items.indexOf(editing)] = record;
      } else {
        if (!submitKey) submitKey = api.idempotencyKey();
        record = normaliseItem((await api.post("/inventory", payload, { idempotencyKey: submitKey })).item);
        items.push(record);
      }
    } catch (error) {
      savingItem = false;
      $("#item-save").disabled = false;
      submitKey = "";
      if (error.status === 409) {
        fieldError(fields.sku, error.message);
        fields.sku.focus();
      } else {
        itemMessage.textContent = error.message;
        itemMessage.hidden = false;
      }
      return;
    }

    savingItem = false;
    $("#item-save").disabled = false;

    itemDialog.close();
    closeReorder();

    const position = visible().indexOf(record);
    if (position >= 0) state.page = Math.floor(position / state.size) + 1;
    renderAll();

    if (position >= 0) toast(editing ? `${record.name} was updated.` : `${record.name} was added.`);
    else toast(`${record.name} was ${editing ? "updated" : "added"}, but the current search or filters hide it.`);
  });

  /* ---------- Manage suppliers (add / delete) ---------- */

  const suppliersDialog = $("#suppliers-dialog");
  const supplierList = $("#supplier-list");
  const categoriesDialog = $("#categories-dialog");
  const categoryDialog = $("#category-dialog");
  const categoryForm = $("#category-form");
  const categoryNameInput = $("#category-name");
  const categoryList = $("#category-list");
  let categoryDialogOrigin = "manager";

  function renderCategoryList() {
    const categories = categoryEntries();
    categoryList.innerHTML = categories.length
      ? categories.map((category) => {
          const { name } = category;
          const used = items.filter((item) => sameName(item.category, name)).length;
          const disabled = used > 0 || !category.id;
          const reason = used ? "Still has items" : "Only saved categories can be archived";
          return `<li class="supplier-row" data-id="${escapeHtml(category.id)}">
            <span><strong>${escapeHtml(name)}</strong><small>${used} ${used === 1 ? "item" : "items"}</small></span>
            <button class="icon-action icon-action--danger" type="button" data-category-delete aria-label="Delete category ${escapeHtml(name)}"${disabled ? ` disabled title="Delete category ${escapeHtml(name)} — ${reason}"` : ""}>${glyph("trash", 16)}</button>
          </li>`;
        }).join("")
      : `<li class="supplier-empty">No categories yet.</li>`;
  }

  $("#manage-categories").addEventListener("click", () => {
    renderCategoryList();
    categoriesDialog.showModal();
  });

  $("#category-new").addEventListener("click", () => {
    categoriesDialog.close();
    openCategoryDialog();
  });

  categoryList.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-category-delete]");
    if (!button || button.disabled) return;
    const category = savedCategories.find((entry) => entry.id === button.closest("li").dataset.id);
    if (!category) return;
    if (!await askConfirm({ title: "Delete category?", message: `Delete the category “${category.name}”? It will be moved to the Archive.`, confirmText: "Delete", danger: true })) return;
    try {
      await api.del(`/inventory/categories/${category.id}`);
    } catch (error) {
      reportError(error);
      return;
    }

    savedCategories = savedCategories.filter((entry) => entry !== category);
    if (sameName(state.category, category.name)) state.category = "all";
    renderCategories();
    renderCategoryList();
    renderTable();
    toast(`${category.name} was moved to the Archive.`);
  });

  categoryNameInput.addEventListener("input", () => fieldError(categoryNameInput, ""));

  let savingCategory = false;
  categoryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (savingCategory) return;

    const name = categoryNameInput.value.trim().replace(/\s+/g, " ");
    if (!name) {
      fieldError(categoryNameInput, "Enter the category name.");
      categoryNameInput.focus();
      return;
    }

    const allNames = [...savedCategories.map((category) => category.name), ...items.map((item) => item.category)];
    if (allNames.some((existing) => sameName(existing, name))) {
      fieldError(categoryNameInput, "A category with this name already exists.");
      categoryNameInput.focus();
      return;
    }

    savingCategory = true;
    $("#category-save").disabled = true;
    try {
      savedCategories.push((await api.post("/inventory/categories", { name })).category);
    } catch (error) {
      fieldError(categoryNameInput, error.message);
      categoryNameInput.focus();
      savingCategory = false;
      $("#category-save").disabled = false;
      return;
    }

    savingCategory = false;
    $("#category-save").disabled = false;
    categoryForm.reset();
    fieldError(categoryNameInput, "");
    categoryDialog.close();
    const returnToItem = categoryDialogOrigin === "item";
    categoryDialogOrigin = "manager";
    renderCategories();
    renderCategoryList();
    if (returnToItem) {
      fields.category.value = name;
      categoryBefore = name;
      showImage();
    } else {
      categoriesDialog.showModal();
    }
    toast(`${name} was added as a category.`);
  });

  function resetCategoryDialog() {
    categoryForm.reset();
    fieldError(categoryNameInput, "");
  }

  function openCategoryDialog(origin = "manager") {
    categoryDialogOrigin = origin;
    resetCategoryDialog();
    categoryDialog.showModal();
    categoryNameInput.focus();
  }

  $("#category-cancel").addEventListener("click", () => categoryDialog.close());
  categoryDialog.addEventListener("close", resetCategoryDialog);

  function renderSupplierList() {
    supplierList.innerHTML = suppliers.length
      ? suppliers.map((supplier) => {
          const used = items.filter((item) => sameName(item.supplier, supplier.name)).length;
          return `<li class="supplier-row" data-id="${escapeHtml(supplier.id)}">
            <span><strong>${escapeHtml(supplier.name)}</strong><small>${used} ${used === 1 ? "item" : "items"}</small></span>
            <button class="icon-action icon-action--danger" type="button" data-supplier-delete aria-label="Delete supplier ${escapeHtml(supplier.name)}"${used ? ` disabled title="Delete supplier ${escapeHtml(supplier.name)} — still has items"` : ""}>${glyph("trash", 16)}</button>
          </li>`;
        }).join("")
      : `<li class="supplier-empty">No suppliers yet.</li>`;
  }

  $("#manage-suppliers").addEventListener("click", () => {
    renderSupplierList();
    suppliersDialog.showModal();
  });

  $("#supplier-new").addEventListener("click", () => {
    suppliersDialog.close();
    openSupplierDialog();
  });

  supplierList.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-supplier-delete]");
    if (!button || button.disabled) return;
    const supplier = suppliers.find((entry) => entry.id === button.closest("li").dataset.id);
    if (!supplier) return;
    if (!await askConfirm({ title: "Delete supplier?", message: `Delete the supplier “${supplier.name}”? It will be moved to the Archive.`, confirmText: "Delete", danger: true })) return;
    try {
      await api.del(`/suppliers/${supplier.id}`);
    } catch (error) {
      reportError(error);
      return;
    }
    suppliers.splice(suppliers.indexOf(supplier), 1);
    if (state.supplier === supplier.name) state.supplier = "all";
    renderSupplierControls();
    renderSupplierList();
    renderTable();
    toast(`${supplier.name} was moved to the Archive.`);
  });

  let savingSupplier = false;

  function resetSupplierDialog() {
    supplierForm.reset();
    fieldError(supplierInput, "");
  }

  function openSupplierDialog() {
    resetSupplierDialog();
    supplierDialog.showModal();
    supplierInput.focus();
  }

  $("#supplier-cancel").addEventListener("click", () => {
    supplierDialog.close();
  });

  supplierDialog.addEventListener("close", resetSupplierDialog);

  supplierInput.addEventListener("input", () => fieldError(supplierInput, ""));

  supplierForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (savingSupplier) return;

    const name = supplierInput.value.trim().replace(/\s+/g, " ");
    if (!name) {
      fieldError(supplierInput, "Enter the supplier name.");
      supplierInput.focus();
      return;
    }
    if (suppliers.some((supplier) => sameName(supplier.name, name))) {
      fieldError(supplierInput, "A supplier with this name already exists.");
      supplierInput.focus();
      return;
    }

    savingSupplier = true;
    $("#supplier-save").disabled = true;

    try {
      suppliers.push((await api.post("/suppliers", { name })).supplier);
    } catch (error) {
      savingSupplier = false;
      $("#supplier-save").disabled = false;
      fieldError(supplierInput, error.message);
      return;
    }

    savingSupplier = false;
    $("#supplier-save").disabled = false;

    renderSupplierControls();
    fields.supplier.value = name;
    supplierBefore = name;
    fieldError(fields.supplier, "");
    supplierDialog.close();
    toast(`${name} was added as a supplier.`);
  });

  [itemDialog, supplierDialog, categoriesDialog, categoryDialog].forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) event.stopPropagation();
    });
  });

  $$("[data-glyph]").forEach((el) => {
    el.innerHTML = glyph(el.dataset.glyph, el.closest(".reorder-menu") ? 14 : el.closest(".modal") ? 16 : 20);
  });

  async function load() {
    if (loading) return;
    loading = true;
    try {
      try {
        const [inv, sup] = await Promise.all([api.get("/inventory"), api.get("/suppliers")]);
        items = inv.items.map(normaliseItem);
        suppliers = sup.suppliers;
      } catch (error) {
        reportError(error);
      }
      try {
        savedCategories = (await api.get("/inventory/categories")).categories;
      } catch (error) {
        reportError(error);
      }
      const target = notificationTarget;
      notificationTarget = null;
      if (target && target.type === "inventory") {
        const index = visible().findIndex((item) => item.id === target.id);
        if (index >= 0) state.page = Math.floor(index / state.size) + 1;
      }
      loaded = true;
      renderSupplierControls();
      renderAll();
      if (target && target.type === "inventory") {
        const row = [...rows.querySelectorAll("tr[data-id]")].find((item) => item.dataset.id === target.id);
        app.highlightNotification(row);
      } else if (target && target.type === "supplier") {
        renderSupplierList();
        suppliersDialog.showModal();
        const entry = [...supplierList.querySelectorAll(".supplier-row[data-id]")].find((item) => item.dataset.id === target.id);
        app.highlightNotification(entry);
      } else if (target && target.type === "category") {
        renderCategoryList();
        categoriesDialog.showModal();
        const entry = [...categoryList.querySelectorAll(".supplier-row[data-id]")].find((item) => item.dataset.id === target.id);
        app.highlightNotification(entry);
      }
    } finally {
      loading = false;
    }
  }

  renderSupplierControls();
  renderAll();
  load();
  window.addEventListener("focus", load);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) load();
  });
})();