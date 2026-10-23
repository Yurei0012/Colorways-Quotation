/* Saved Quotations — searchable list, status editing, and document preview. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return;

  const { $, escapeHtml, toast, store } = app;
  const canEditQuotations = () => {
    const session = window.ColorwaysAuth && window.ColorwaysAuth.session();
    return Boolean(session && (session.role === "admin" || session.access?.quotation));
  };
  const STORAGE_KEY = "colorways.quotations";
  const STATUSES = ["Not Ordered", "Ordered", "Sent", "Pending"];
  const CREATOR_BY_QUOTATION_NO = Object.freeze({
    "2394001994": "Matt Navarez",
    "2394001995": "Maria Santos",
    "2394001996": "John Reyes",
    "2394001997": "Angela Cruz",
    "2394001998": "Kevin Mendoza",
    "2394001999": "Ryuji Florendo",
    "2394002000": "Patricia Lim",
    "2394002001": "Daniel Ramos",
    "2394002002": "Nicole Garcia",
  });
  const SAMPLE_ORDERS = Object.freeze({
    "2394001994": [
      { description: "Copy paper, A4 · 80 gsm · ream", qty: 120, unitPrice: 245 },
      { description: "Copy paper, Legal · 80 gsm · ream", qty: 80, unitPrice: 285 },
      { description: "Document folder, long · pack", qty: 100, unitPrice: 180 },
      { description: "Printer ink, black · bottle", qty: 60, unitPrice: 520 },
    ],
    "2394001995": [
      { description: "Permanent marker · box of 12", qty: 45, unitPrice: 210 },
      { description: "Ballpoint pen, blue · box", qty: 80, unitPrice: 125 },
      { description: "Packaging tape · roll", qty: 100, unitPrice: 99.8 },
    ],
    "2394001996": [
      { description: "Composition notebook · dozen", qty: 70, unitPrice: 360 },
      { description: "Color pencils · set of 24", qty: 55, unitPrice: 185 },
      { description: "Highlighter · assorted pack", qty: 40, unitPrice: 240 },
    ],
    "2394001997": [
      { description: "Copy paper, A4 · 80 gsm · ream", qty: 150, unitPrice: 245 },
      { description: "Printer ink, cyan · bottle", qty: 35, unitPrice: 560 },
      { description: "Stapler · heavy duty", qty: 25, unitPrice: 420 },
    ],
    "2394001998": [
      { description: "Wooden pencil · box of 12", qty: 90, unitPrice: 72 },
      { description: "Eraser · pack of 20", qty: 65, unitPrice: 95 },
      { description: "Plastic ruler · 30 cm · dozen", qty: 45, unitPrice: 180 },
    ],
    "2394001999": [
      { description: "Engineering pad · A3 · pack", qty: 110, unitPrice: 295 },
      { description: "Drafting pencil · set of 6", qty: 75, unitPrice: 330 },
      { description: "Measuring scale · stainless", qty: 45, unitPrice: 680 },
    ],
    "2394002000": [
      { description: "Ledger book · 12-column", qty: 60, unitPrice: 245 },
      { description: "Carbon paper · box", qty: 35, unitPrice: 310 },
      { description: "Receipt book · duplicate · pack", qty: 90, unitPrice: 145 },
    ],
    "2394002001": [
      { description: "Art paper · assorted · pack", qty: 85, unitPrice: 220 },
      { description: "Crayons · box of 24", qty: 70, unitPrice: 155 },
      { description: "White craft glue · bottle", qty: 50, unitPrice: 98 },
    ],
    "2394002002": [
      { description: "Shipping label · A4 · pack", qty: 100, unitPrice: 175 },
      { description: "Utility cutter · retractable", qty: 35, unitPrice: 260 },
      { description: "Scissors · 8 inch · dozen", qty: 25, unitPrice: 390 },
    ],
  });

  function quotationItemAmount(item) {
    const quantity = Number(item?.qty ?? item?.quantity) || 0;
    const unitPrice = Number(item?.unitPrice ?? item?.price) || 0;
    return Number(item?.amount) || quantity * unitPrice;
  }

  function quotationItemsTotal(items) {
    return items.reduce((sum, item) => sum + quotationItemAmount(item), 0);
  }

  const makeSamples = () => [
    ["2394001994", "FCIE", "09 Oct 2026", "Matt Navarez", "Ordered"],
    ["2394001995", "ABC Manufacturing", "08 Oct 2026", "Maria Santos", "Sent"],
    ["2394001996", "PrimeTech Solutions", "07 Oct 2026", "John Reyes", "Pending"],
    ["2394001997", "Davao Industrial Corp.", "06 Oct 2026", "Angela Cruz", "Not Ordered"],
    ["2394001998", "Pacific Office Supplies", "05 Oct 2026", "Mark Garcia", "Ordered"],
    ["2394001999", "MetroBuild Construction", "04 Oct 2026", "Ryuji Florendo", "Sent"],
    ["2394002000", "Golden Harvest Trading", "03 Oct 2026", "Maria Santos", "Pending"],
    ["2394002001", "NextWave Electronics", "02 Oct 2026", "John Reyes", "Ordered"],
    ["2394002002", "Summit Packaging Inc.", "01 Oct 2026", "Angela Cruz", "Not Ordered"],
  ].map(([quotationNo, company, savedDate, seedCreator, status], index) => ({
    id: `sample-quotation-${index + 1}`,
    quotationNo,
    client: company,
    company,
    contact: `${seedCreator} · Purchasing Officer`,
    address: "Silang, Cavite",
    savedDate: new Date(Date.UTC(2026, 9, Number(savedDate.slice(0, 2)))).toISOString(),
    createdBy: CREATOR_BY_QUOTATION_NO[quotationNo] || seedCreator,
    status,
    total: quotationItemsTotal(SAMPLE_ORDERS[quotationNo]),
    date: savedDate,
    validUntil: "28 Oct 2026",
    payment: "30 days",
    items: SAMPLE_ORDERS[quotationNo].map((item) => ({ ...item })),
  }));

  function storedQuotationNumber(record) {
    const id = String(record?.id ?? "").trim();
    return String(record?.quotationNo || record?.number || record?.quotationNumber || record?.quotation_number || record?.quoteNumber || record?.quote_number || record?.quotationId || record?.quotation_id || record?.quoteNo || record?.quote_no || record?.quote_id || (/^\d{10}$/.test(id) ? id : "")).trim();
  }

  function loadQuotations() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null) {
        const seeded = makeSamples();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
        return seeded;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return makeSamples();
      let records = parsed;

      let sampleDataUpdated = false;
      records = records.map((record) => {
        if (!record || typeof record !== "object") return record;
        const quotationNo = storedQuotationNumber(record);
        const creator = CREATOR_BY_QUOTATION_NO[quotationNo];
        const items = SAMPLE_ORDERS[quotationNo];
        const expectedTotal = items ? quotationItemsTotal(items) : null;
        const creatorNeedsUpdate = Boolean(creator && record.createdBy !== creator);
        const itemsNeedUpdate = Boolean(items && JSON.stringify(record.items) !== JSON.stringify(items));
        const totalNeedsUpdate = Boolean(items && Number(record.total ?? record.totalAmount) !== expectedTotal);
        if (!creatorNeedsUpdate && !itemsNeedUpdate && !totalNeedsUpdate) return record;
        sampleDataUpdated = true;
        return {
          ...record,
          ...(creator ? { createdBy: creator } : {}),
          ...(items ? { items: items.map((item) => ({ ...item })), total: expectedTotal } : {}),
        };
      });

      const validRecords = records.filter((record) => record && typeof record === "object");
      const malformedRecordsRemoved = validRecords.length !== records.length;
      if (sampleDataUpdated || malformedRecordsRemoved) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(validRecords)); } catch (_) { /* Keep the corrected rows visible for this page load. */ }
      }
      return validRecords.map((record, index) => normaliseQuotation(record, index)).filter(Boolean);
    } catch (_) {
      return makeSamples();
    }
  }

  function normaliseQuotation(quotation, index) {
    if (!quotation || typeof quotation !== "object") return null;
    const quotationNo = storedQuotationNumber(quotation) || "—";
    const company = [quotation?.company, quotation?.companyName]
      .map((value) => String(value ?? "").trim())
      .find((value) => value && value !== "—");
    return {
      id: String(quotation?.id || `quotation-${index + 1}`),
      quotationNo,
      client: String(quotation?.client || quotation?.clientName || "Client"),
      clientId: String(quotation?.clientId || ""),
      company: company || "—",
      contact: String(quotation?.contact || quotation?.designation || "Purchasing contact"),
      address: String(quotation?.address || "—"),
      savedDate: quotation?.savedDate || quotation?.createdAt || new Date().toISOString(),
      createdAt: quotation?.createdAt || quotation?.savedDate || new Date().toISOString(),
      createdBy: String(quotation?.createdBy || quotation?.creator || "Workspace user"),
      mobile: String(quotation?.mobile || ""),
      designation: String(quotation?.designation || ""),
      wholesale: Boolean(quotation?.wholesale),
      status: STATUSES.includes(quotation?.status) ? quotation.status : "Not Ordered",
      total: Number(quotation?.total ?? quotation?.totalAmount) || 0,
      date: String(quotation?.date || "14 Oct 2026"),
      validUntil: String(quotation?.validUntil || "28 Oct 2026"),
      payment: String(quotation?.payment || "30 days"),
      items: Array.isArray(quotation?.items) ? quotation.items.filter((item) => item && typeof item === "object") : (SAMPLE_ORDERS[quotationNo] || []),
      pdfPageCount: Math.max(0, Math.floor(Number(quotation?.pdfPageCount) || 0)),
      revisionRequest: String(quotation?.revisionRequest || ""),
    };
  }

  let quotations = loadQuotations();
  let selectedId = quotations[0]?.id || null;
  let deleteTargetId = null;
  let searchTerm = "";

  const rows = $("#saved-quotation-rows");
  const searchInput = $("#saved-search");
  const sortSelect = $("#saved-sort");
  const statusDialog = $("#status-dialog");
  const revisionDialog = $("#revision-dialog");
  const deleteDialog = $("#delete-dialog");
  const pdfPreviewDialog = $("#pdf-preview-dialog");
  const pdfPagesHost = $("#pdf-preview-pages");
  const ITEMS_PER_PDF_PAGE = 10;
  let activePdfPage = 0;

  const esc = (value) => escapeHtml(String(value ?? ""));
  const money = (value) => new Intl.NumberFormat("en-PH", {
    style: "currency", currency: "PHP", minimumFractionDigits: 2,
  }).format(Number(value) || 0).replace("PHP", "₱");

  function dateLabel(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return esc(value);
    return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(quotations));
      return true;
    } catch (_) {
      toast("Couldn't save. Your browser may be blocking storage.", 4000);
      return false;
    }
  }

  function selectedQuotation() {
    return quotations.find((quotation) => quotation.id === selectedId) || null;
  }

  function visibleQuotations() {
    const q = searchTerm.trim().toLowerCase();
    const list = quotations.filter((quotation) => !q || [
      quotation.quotationNo, quotation.company, quotation.client,
      quotation.createdBy, quotation.status, dateLabel(quotation.savedDate),
    ].some((part) => String(part).toLowerCase().includes(q)));

    switch (sortSelect.value) {
      case "oldest": return list.sort((a, b) => new Date(a.savedDate) - new Date(b.savedDate));
      case "amount-high": return list.sort((a, b) => b.total - a.total);
      case "amount-low": return list.sort((a, b) => a.total - b.total);
      default: return list.sort((a, b) => new Date(b.savedDate) - new Date(a.savedDate));
    }
  }

  function renderRows() {
    const visible = visibleQuotations();
    if (!visible.length) {
      rows.innerHTML = `<tr><td class="saved-empty" colspan="7">${quotations.length ? "No quotations match your search." : "No saved quotations yet."}</td></tr>`;
      return;
    }

    rows.innerHTML = visible.map((quotation) => `
      <tr class="saved-row${quotation.id === selectedId ? " is-selected" : ""}" data-id="${esc(quotation.id)}" tabindex="0" aria-selected="${quotation.id === selectedId}">
        <td>${esc(quotation.quotationNo)}</td>
        <td>${esc(quotation.company)}</td>
        <td>${dateLabel(quotation.savedDate)}</td>
        <td>${esc(quotation.createdBy)}</td>
        <td><span class="saved-status saved-status--${quotation.status.toLowerCase().replaceAll(" ", "-")}">${esc(quotation.status)}</span></td>
        <td class="saved-amount">${money(quotation.total)}</td>
        <td><button class="saved-edit-status" type="button" data-action="status" data-id="${esc(quotation.id)}"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m10.8 2.2 3 3L5.2 13.8l-3.4.8.8-3.4z"/><path d="m9.5 3.5 3 3"/></svg> Edit Status</button></td>
      </tr>`).join("");
  }

  function renderPaper(quotation) {
    const paper = $("#quotation-paper");
    if (!quotation) {
      paper.innerHTML = `<div class="saved-paper-empty">Choose a saved quotation to see its preview.</div>`;
      return;
    }

    const itemRows = quotation.items.map((item) => {
      const qty = Number(item.qty ?? item.quantity) || 0;
      const price = Number(item.unitPrice ?? item.price) || 0;
      const amount = Number(item.amount) || qty * price;
      return `<tr><td>${qty}</td><td>${esc(item.uom || "—")}</td><td>${esc(item.name || item.description || "Item")}</td><td>${esc(item.description || item.brand || "—")}</td><td>${documentMoney(price)}</td><td>${documentMoney(amount)}</td></tr>`;
    }).join("");

    paper.innerHTML = `
      <div class="saved-document-preview">
        <header class="saved-document-brand"><img src="../Images/colorwaysLogo.jpg" alt="Colorways logo"><strong>COLORWAYS OFFICE AND SCHOOL SUPPLIES</strong><span>0521 Arnaldo Highway, Brgy. Santiago, General Trias City, Cavite</span><span>(046) 4873741 / 09660042202</span></header>
        <div class="saved-document-to"><strong>TO:</strong><strong>${esc(quotation.client)}</strong><span>${esc(quotation.contact)}</span><span>${esc(quotation.company)}</span><span>${esc(quotation.address)}</span></div>
        <div class="saved-document-subject"><strong>SUBJECT: QUOTATION FOR REQUESTED ITEMS</strong><span>Date: ${esc(quotation.date)}<br>No.: QT-${esc(quotation.quotationNo)}</span></div>
        <table class="saved-document-table"><thead><tr><th>QTY</th><th>UOM</th><th>ITEM</th><th>DESCRIPTION</th><th>UNIT PRICE</th><th>TOTAL PRICE</th></tr></thead><tbody>${itemRows}</tbody></table>
        <p class="saved-document-nothing">**** NOTHING FOLLOWS ****</p>
        <div class="saved-document-total"><strong>TOTAL QUOTED PRICE:</strong><strong>${documentMoney(quotation.total)}</strong></div>
        <div class="saved-document-terms"><strong>TERMS AND CONDITIONS:</strong><p>1. Prices quoted herein are valid for thirty (30) days from the date of this quotation unless otherwise stated.</p><p>2. Delivery lead time is 1-3 days depending on order volume, and may take up to 7 days for bulk orders.</p></div>
        <div class="saved-document-signature"><strong>RYUJI S. FLORENDO</strong><span>COLORWAYS OFFICE AND SCHOOL SUPPLIES</span></div>
        <p class="saved-document-generated">*** THIS IS SYSTEM GENERATED QUOTATION ***</p>
      </div>`;
  }

  function documentMoney(value) {
    return `P${Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function previewPageMarkup(quotation, items, pageIndex, pageCount) {
    const isFirstPage = pageIndex === 0;
    const isLastPage = pageIndex === pageCount - 1;
    const itemRows = items.map((item) => {
      const quantity = Number(item.qty ?? item.quantity) || 0;
      const unitPrice = Number(item.unitPrice ?? item.price) || 0;
      const amount = Number(item.amount) || quantity * unitPrice;
      return `<tr><td>${quantity}</td><td>${esc(item.uom || "—")}</td><td>${esc(item.name || item.description || "Item")}</td><td>${esc(item.description || item.brand || "—")}</td><td>${documentMoney(unitPrice)}</td><td>${documentMoney(amount)}</td></tr>`;
    }).join("");
    const emptyRow = `<tr><td class="pdf-empty-items" colspan="6">No line items are attached to this quotation.</td></tr>`;

    return `<article class="pdf-document-page" data-pdf-page="${pageIndex}"${pageIndex ? " hidden" : ""}>
      <header class="pdf-letterhead"><img src="../Images/colorwaysLogo.jpg" alt="Colorways logo"><strong>COLORWAYS OFFICE AND SCHOOL SUPPLIES</strong><span>0521 Arnaldo Highway, Brgy. Santiago, General Trias City, Cavite</span><span>(046) 4873741 / 09660042202</span></header>
      ${isFirstPage ? `<section class="pdf-recipient"><strong>TO:</strong><strong>${esc(quotation.client)}</strong><span>${esc(quotation.contact)}</span><span>${esc(quotation.company)}</span><span>${esc(quotation.address)}</span></section>
      <div class="pdf-subject"><strong>SUBJECT: QUOTATION FOR REQUESTED ITEMS</strong><span>Date: ${esc(quotation.date)}<br>No.: QT-${esc(quotation.quotationNo)}</span></div>` : `<p class="pdf-continuation">QT-${esc(quotation.quotationNo)} · QUOTATION FOR REQUESTED ITEMS · continued</p>`}
      <hr class="pdf-reference-rule">
      <table class="pdf-line-items pdf-reference-table"><thead><tr><th>QTY</th><th>UOM</th><th>ITEM</th><th>DESCRIPTION</th><th>UNIT PRICE</th><th>TOTAL PRICE</th></tr></thead><tbody>${itemRows || emptyRow}</tbody></table>
      ${isLastPage ? `<p class="pdf-reference-nothing">**** NOTHING FOLLOWS ****</p>
      <section class="pdf-reference-total"><strong>TOTAL QUOTED PRICE:</strong><strong>${documentMoney(quotation.total)}</strong></section>
      <section class="pdf-reference-terms"><strong>TERMS AND CONDITIONS:</strong><p>1. Prices quoted herein are valid for thirty (30) days from the date of this quotation unless otherwise stated.</p><p>2. Delivery lead time is 1-3 days depending on order volume, and may take up to 7 days for bulk orders.</p></section>
      <section class="pdf-reference-signature"><strong>RYUJI S. FLORENDO</strong><span>COLORWAYS OFFICE AND SCHOOL SUPPLIES</span></section>
      <p class="pdf-reference-generated">*** THIS IS SYSTEM GENERATED QUOTATION ***</p>` : ""}
    </article>`;
  }

  function updatePdfPager() {
    const pages = Array.from(pdfPagesHost.querySelectorAll(".pdf-document-page"));
    if (!pages.length) return;
    activePdfPage = Math.max(0, Math.min(activePdfPage, pages.length - 1));
    pages.forEach((page, index) => { page.hidden = index !== activePdfPage; });
    $("#pdf-page-count").textContent = `${activePdfPage + 1} / ${pages.length}`;
    $("#pdf-page-previous").disabled = activePdfPage === 0;
    $("#pdf-page-next").disabled = activePdfPage === pages.length - 1;
  }

  function openPdfPreview() {
    const quotation = selectedQuotation();
    if (!quotation) return;
    const items = Array.isArray(quotation.items) ? quotation.items.filter((item) => item && typeof item === "object") : [];
    const calculatedPageCount = Math.max(1, Math.ceil(items.length / ITEMS_PER_PDF_PAGE));
    const pageCount = quotation.pdfPageCount > 0 ? quotation.pdfPageCount : calculatedPageCount;
    const itemsPerPage = Math.max(1, Math.ceil(items.length / pageCount));
    const pages = Array.from({ length: pageCount }, (_, index) => {
      const pageItems = items.slice(index * itemsPerPage, (index + 1) * itemsPerPage);
      return previewPageMarkup(quotation, pageItems, index, pageCount);
    });

    activePdfPage = 0;
    pdfPagesHost.innerHTML = pages.join("");
    $("#pdf-quotation-number").textContent = `QT-${quotation.quotationNo}`;
    updatePdfPager();
    pdfPreviewDialog.showModal();
  }

  function renderSelection() {
    const quotation = selectedQuotation();
    const count = $("#saved-selection-count");
    count.textContent = quotation ? "1 quotation selected" : "0 quotations selected";
    $("#delete-selected").disabled = !quotation;
    $("#delete-current").disabled = !quotation;
    $("#print-preview").disabled = !quotation;
    $("#edit-current").disabled = !quotation || !canEditQuotations();
    $("#request-revision").disabled = !quotation;
    $("#preview-client").textContent = quotation?.client || "Select a quotation";
    $("#preview-number").textContent = quotation ? `QT-${quotation.quotationNo}` : "";
    renderPaper(quotation);
  }

  function render() {
    renderRows();
    renderSelection();
    app.hydrateIcons(document);
  }

  function openStatus(id) {
    const quotation = quotations.find((item) => item.id === id);
    if (!quotation) return;
    selectedId = id;
    $("#status-quotation-label").textContent = `Quotation QT-${quotation.quotationNo} · ${quotation.company}`;
    $("#status-value").value = quotation.status;
    render();
    statusDialog.showModal();
  }

  function askDelete(id) {
    const quotation = quotations.find((item) => item.id === id);
    if (!quotation) return;
    deleteTargetId = id;
    $("#saved-delete-message").textContent = `Quotation QT-${quotation.quotationNo} for ${quotation.company} will be removed from this browser.`;
    deleteDialog.showModal();
  }

  function deleteQuotation() {
    const target = quotations.findIndex((item) => item.id === deleteTargetId);
    if (target < 0) return;
    const [removed] = quotations.splice(target, 1);
    if (selectedId === deleteTargetId) selectedId = quotations[0]?.id || null;
    deleteTargetId = null;
    persist();
    store.archive("Quotation", removed);
    store.addLog({ activity: "Deleted Saved Quotation", module: "Quotations", detail: "Deleted a saved quotation." });
    deleteDialog.close();
    render();
    toast("Quotation deleted.");
  }

  $("#saved-search-form").addEventListener("submit", (event) => {
    event.preventDefault();
    searchTerm = searchInput.value;
    renderRows();
  });
  searchInput.addEventListener("input", () => {
    searchTerm = searchInput.value;
    renderRows();
  });
  sortSelect.addEventListener("change", renderRows);

  rows.addEventListener("click", (event) => {
    const statusButton = event.target.closest('[data-action="status"]');
    if (statusButton) {
      openStatus(statusButton.dataset.id);
      return;
    }
    const row = event.target.closest("tr[data-id]");
    if (row) {
      selectedId = row.dataset.id;
      render();
    }
  });
  rows.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && event.target.matches("tr[data-id]")) {
      event.preventDefault();
      selectedId = event.target.dataset.id;
      render();
    }
  });

  $("#status-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const quotation = selectedQuotation();
    if (!quotation) return;
    quotation.status = $("#status-value").value;
    if (!persist()) return;
    store.addLog({ activity: "Updated Quotation Status", module: "Quotations", detail: `Changed QT-${quotation.quotationNo} to ${quotation.status}.` });
    statusDialog.close();
    render();
    toast("Quotation status updated.");
  });

  $("#request-revision").addEventListener("click", () => {
    const quotation = selectedQuotation();
    if (!quotation) return;
    $("#revision-quotation-label").textContent = `QT-${quotation.quotationNo} · ${quotation.client}`;
    $("#revision-message").value = quotation.revisionRequest || "";
    revisionDialog.showModal();
  });
  $("#revision-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const quotation = selectedQuotation();
    const note = $("#revision-message").value.trim();
    if (!quotation || !note) return;
    quotation.revisionRequest = note;
    if (!persist()) return;
    store.addLog({ activity: "Requested Quotation Revision", module: "Quotations", detail: `Requested a revision for QT-${quotation.quotationNo}.` });
    revisionDialog.close();
    toast("Revision request saved.");
  });

  $("#delete-selected").addEventListener("click", () => selectedId && askDelete(selectedId));
  $("#delete-current").addEventListener("click", () => selectedId && askDelete(selectedId));
  $("#edit-current").addEventListener("click", () => {
    const quotation = selectedQuotation();
    if (!quotation) return;
    try {
      sessionStorage.setItem("colorways.quotation.edit", JSON.stringify(quotation));
      window.location.href = "quotation.html";
    } catch (error) {
      console.error("Could not open the quotation for editing.", error);
      toast("Couldn't prepare this quotation for editing. Browser session storage may be unavailable.", 4500);
    }
  });
  $("#confirm-saved-delete").addEventListener("click", deleteQuotation);
  $("#print-preview").addEventListener("click", openPdfPreview);
  $("#pdf-preview-close").addEventListener("click", () => pdfPreviewDialog.close());
  $("#pdf-page-previous").addEventListener("click", () => { activePdfPage -= 1; updatePdfPager(); });
  $("#pdf-page-next").addEventListener("click", () => { activePdfPage += 1; updatePdfPager(); });
  $("#pdf-print").addEventListener("click", () => window.print());
  pdfPreviewDialog.addEventListener("click", (event) => {
    if (event.target === pdfPreviewDialog) pdfPreviewDialog.close();
  });
  document.querySelectorAll(".saved-dialog [data-close]").forEach((button) => {
    button.addEventListener("click", () => button.closest("dialog").close());
  });

  render();
})();
