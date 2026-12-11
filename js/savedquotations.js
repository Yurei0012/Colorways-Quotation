/* Saved Quotations — searchable list, status editing, and document preview. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return;

  const { $, icon, escapeHtml, toast, api, reportError, isAdmin, confirm: askConfirm } = app;
  let notificationTarget = app.takeNotificationTarget("quotation");
  const canEditQuotations = () => {
    const session = window.ColorwaysAuth && window.ColorwaysAuth.session();
    return Boolean(session && (session.role === "admin" || session.access?.quotation));
  };
  const STATUSES = ["Pending", "Ordered", "Sent", "Cancelled"];
  const DEFAULT_TERMS = [
    "1. Prices quoted herein are valid for thirty (30) days from the date of this quotation unless otherwise stated.",
    "2. Delivery lead time is 1-3 days depending on order volume, and may take up to 7 days for bulk orders.",
  ];
  let footer = null; // PDF footer chosen in Settings
  let terms = DEFAULT_TERMS;
  let loaded = false;

  function normaliseQuotation(quotation, index) {
    if (!quotation || typeof quotation !== "object") return null;
    return {
      ...quotation,
      id: String(quotation.id || `quotation-${index + 1}`),
      company: String(quotation.company || "—"),
      status: STATUSES.includes(quotation.status) ? quotation.status : "Pending",
      total: Number(quotation.total) || 0,
      items: Array.isArray(quotation.items) ? quotation.items.filter((item) => item && typeof item === "object") : [],
      pdfPageCount: 0,
    };
  }

  let quotations = [];
  let selectedId = null;
  const selectedIds = new Set();
  let deleteTargetId = null;
  let searchTerm = "";

  const rows = $("#saved-quotation-rows");
  const tableScroll = $(".saved-table-scroll");
  const pagination = $("#saved-pagination");
  const paper = $("#quotation-paper");
  const paperWrap = paper.parentElement;
  const searchInput = $("#saved-search");
  const sortSelect = $("#saved-sort");
  const statusDialog = $("#status-dialog");
  const deleteDialog = $("#delete-dialog");
  const pdfPreviewDialog = $("#pdf-preview-dialog");
  const pdfPagesHost = $("#pdf-preview-pages");
  const ITEMS_PER_PDF_PAGE = 10;
  const MAX_QUOTATIONS_PER_PAGE = 7;
  let currentPage = 1;
  const PREVIEW_PAGE_WIDTH = 520;
  const PREVIEW_PAGE_HEIGHT = PREVIEW_PAGE_WIDTH * 297 / 210;
  let activePdfPage = 0;

  const esc = (value) => escapeHtml(String(value ?? ""));
  const money = (value) => new Intl.NumberFormat("en-PH", {
    style: "currency", currency: "PHP", minimumFractionDigits: 2,
  }).format(Number(value) || 0).replace("PHP", "₱");

  const pad2 = (n) => String(n).padStart(2, "0");

  /** 00:00:00 (24-hour, this computer's clock) */
  function timeLabel(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  }

  function dateLabel(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return esc(value);
    return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(date);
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
    const pageCount = Math.max(1, Math.ceil(visible.length / MAX_QUOTATIONS_PER_PAGE));
    currentPage = Math.min(currentPage, pageCount);
    const { start, end } = pageRange(currentPage, visible.length, pageCount);
    const pageRows = visible.slice(start, end);
    tableScroll.classList.toggle("saved-table-scroll--filled", visible.length >= 5);
    renderPagination(visible.length, pageCount);

    if (!visible.length) {
      rows.innerHTML = `<tr><td class="saved-empty" colspan="${isAdmin ? 8 : 7}">${!loaded ? "Loading quotations…" : quotations.length ? "No quotations match your search." : "No saved quotations yet."}</td></tr>`;
      syncSelectAll(visible);
      return;
    }

    rows.innerHTML = pageRows.map((quotation) => `
      <tr class="saved-row${selectedIds.has(String(quotation.id)) ? " is-selected" : ""}" data-id="${esc(quotation.id)}" tabindex="0" aria-selected="${selectedIds.has(String(quotation.id))}">
        <td class="col-center select-col"><input type="checkbox" data-select-id="${esc(quotation.id)}" aria-label="Select quotation QT-${esc(quotation.quotationNo)}"${selectedIds.has(String(quotation.id)) ? " checked" : ""}></td>
        <td>${esc(quotation.quotationNo)}</td>
        <td>${esc(quotation.company)}</td>
        <td><span class="saved-stamp"><span>${dateLabel(quotation.savedDate)}</span><span>${timeLabel(quotation.savedDate)}</span></span></td>
        <td>${esc(quotation.createdBy)}</td>
        <td><span class="saved-status saved-status--${quotation.status.toLowerCase().replaceAll(" ", "-")}">${esc(quotation.status)}</span></td>
        <td class="saved-amount">${money(quotation.total)}</td>
        ${isAdmin ? `<td><button class="saved-edit-status" type="button" data-action="status" data-id="${esc(quotation.id)}">${icon("pencil", 13)} Edit Status</button></td>` : ""}
      </tr>`).join("");
    syncSelectAll(visible);
  }

  function syncSelectAll(visible) {
    const ids = visible.map((quotation) => String(quotation.id));
    const selected = ids.filter((id) => selectedIds.has(id)).length;
    const selectAll = $("#saved-select-all");
    selectAll.checked = ids.length > 0 && selected === ids.length;
    selectAll.indeterminate = selected > 0 && selected < ids.length;
  }

  function pageRange(page, total, pageCount) {
    const baseSize = Math.floor(total / pageCount);
    const extraRows = total % pageCount;
    const start = (page - 1) * baseSize + Math.min(page - 1, extraRows);
    return { start, end: start + baseSize + (page <= extraRows ? 1 : 0) };
  }

  function renderPagination(total, pageCount) {
    const { start, end } = pageRange(currentPage, total, pageCount);
    const first = total ? start + 1 : 0;
    const last = total ? end : 0;
    const pageNumbers = pageCount <= 3
      ? Array.from({ length: pageCount }, (_, index) => index + 1)
      : currentPage <= 2
        ? [1, 2, 3]
        : currentPage >= pageCount - 1
          ? [pageCount - 2, pageCount - 1, pageCount]
          : [currentPage - 1, currentPage, currentPage + 1];
    const pageButtons = pageNumbers.map((page) =>
      `<button class="saved-page-button${page === currentPage ? " is-current" : ""}" type="button" data-page="${page}" aria-label="Go to page ${page}"${page === currentPage ? ' aria-current="page"' : ""}>${page}</button>`);

    pagination.innerHTML = `
      <span class="saved-pagination__summary" aria-live="polite">Showing ${first}–${last} of ${total}</span>
      <div class="saved-pagination__pages">
        <button class="saved-page-button" type="button" data-page="${Math.max(1, currentPage - 1)}" aria-label="Previous page"${currentPage === 1 ? " disabled" : ""}>${icon("back", 14)}</button>
        ${pageButtons.join("")}
        <button class="saved-page-button" type="button" data-page="${Math.min(pageCount, currentPage + 1)}" aria-label="Next page"${currentPage === pageCount ? " disabled" : ""}>${icon("arrowRight", 14)}</button>
      </div>`;
  }

  function renderPaper(quotation) {
    if (!quotation) {
      paper.innerHTML = `<div class="saved-paper-empty">Choose a saved quotation to see its preview.</div>`;
      fitQuotationPreview();
      return;
    }

    const itemRows = quotation.items.map((item) => {
      const qty = Number(item.qty ?? item.quantity) || 0;
      const price = Number(item.unitPrice ?? item.price) || 0;
      const amount = Number(item.amount) || qty * price;
      return `<tr><td>${qty}</td><td>${esc(item.uom || "—")}</td><td>${esc(item.name || item.description || "Item")}${item.sku ? ` <small>${esc(item.sku)}</small>` : ""}</td><td>${esc(item.description || item.brand || "—")}</td><td>${documentMoney(price)}</td><td>${documentMoney(amount)}</td></tr>`;
    }).join("");

    paper.innerHTML = `
      <div class="saved-document-preview">
        <header class="saved-document-brand"><img src="Images/colorwaysLogo.jpg" alt="Colorways logo"><strong>COLORWAYS OFFICE AND SCHOOL SUPPLIES</strong><span>0521 Arnaldo Highway, Brgy. Santiago, General Trias City, Cavite</span><span>(046) 4873741 / 09660042202</span></header>
        <div class="saved-document-to"><strong>TO:</strong><strong>${esc(quotation.client)}</strong><span>${esc(quotation.contact)}</span><span>${esc(quotation.company)}</span><span>${esc(quotation.address)}</span></div>
        <div class="saved-document-subject"><strong>SUBJECT: QUOTATION FOR REQUESTED ITEMS</strong><span>Date: ${esc(quotation.date)}<br>No.: QT-${esc(quotation.quotationNo)}</span></div>
        <table class="saved-document-table"><thead><tr><th>QTY</th><th>UOM</th><th>ITEM</th><th>DESCRIPTION</th><th>UNIT PRICE</th><th>TOTAL PRICE</th></tr></thead><tbody>${itemRows}</tbody></table>
        <p class="saved-document-nothing">**** NOTHING FOLLOWS ****</p>
        ${Number(quotation.discountTotal) > 0 ? `<div class="saved-document-total"><strong>SUBTOTAL:</strong><strong>${documentMoney(quotation.subtotal)}</strong></div><div class="saved-document-total"><strong>DISCOUNT:</strong><strong>${documentMoney(quotation.discountTotal)}</strong></div>${Array.isArray(quotation.promotions) && quotation.promotions.length ? `<p>${quotation.promotions.map((promotion) => esc(promotion.name)).join(", ")}</p>` : ""}` : ""}
        <div class="saved-document-total"><strong>TOTAL QUOTED PRICE:</strong><strong>${documentMoney(quotation.total)}</strong></div>
        <div class="saved-document-terms"><strong>TERMS AND CONDITIONS:</strong>${terms.map((term) => `<p>${esc(term)}</p>`).join("")}</div>
        <div class="saved-document-signature"><strong>RYUJI S. FLORENDO</strong><span>COLORWAYS OFFICE AND SCHOOL SUPPLIES</span></div>
        <p class="saved-document-generated">*** THIS IS SYSTEM GENERATED QUOTATION ***</p>
      </div>`;
    fitQuotationPreview();
  }

  function fitQuotationPreview() {
    const wrapStyle = window.getComputedStyle(paperWrap);
    const availableWidth = paperWrap.clientWidth - parseFloat(wrapStyle.paddingLeft) - parseFloat(wrapStyle.paddingRight);
    const availableHeight = paperWrap.clientHeight - parseFloat(wrapStyle.paddingTop) - parseFloat(wrapStyle.paddingBottom);
    if (availableWidth <= 0 || availableHeight <= 0) return;

    const pageScale = Math.min(1, availableWidth / PREVIEW_PAGE_WIDTH, availableHeight / PREVIEW_PAGE_HEIGHT);
    paper.style.width = `${PREVIEW_PAGE_WIDTH * pageScale}px`;
    paper.style.height = `${PREVIEW_PAGE_HEIGHT * pageScale}px`;

    const documentPreview = paper.querySelector(".saved-document-preview");
    if (!documentPreview) return;
    documentPreview.style.zoom = "1";
    const documentWidth = documentPreview.scrollWidth;
    const documentHeight = documentPreview.scrollHeight;
    if (!documentWidth || !documentHeight) return;
    const documentScale = Math.min(1, paper.clientWidth / documentWidth, paper.clientHeight / documentHeight);
    documentPreview.style.zoom = String(documentScale);
  }

  if (typeof ResizeObserver === "function") {
    const previewResizeObserver = new ResizeObserver(fitQuotationPreview);
    previewResizeObserver.observe(paperWrap);
  } else {
    window.addEventListener("resize", fitQuotationPreview);
  }

  function documentMoney(value) {
    return `PHP ${Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function footerMarkup(page, pages) {
    if (!footer || (!footer.text && !footer.pageNumbers)) return "";
    return `<footer class="doc-footer" style="text-align:${esc(footer.align)}">${footer.text ? `<p>${esc(footer.text)}</p>` : ""}${footer.pageNumbers ? `<p>Page ${page} of ${pages}</p>` : ""}</footer>`;
  }

  function previewPageMarkup(quotation, items, pageIndex, pageCount) {
    const isFirstPage = pageIndex === 0;
    const isLastPage = pageIndex === pageCount - 1;
    const itemRows = items.map((item) => {
      const quantity = Number(item.qty ?? item.quantity) || 0;
      const unitPrice = Number(item.unitPrice ?? item.price) || 0;
      const amount = Number(item.amount) || quantity * unitPrice;
      return `<tr><td>${quantity}</td><td>${esc(item.uom || "—")}</td><td>${esc(item.name || item.description || "Item")}${item.sku ? ` <small>${esc(item.sku)}</small>` : ""}</td><td>${esc(item.description || item.brand || "—")}</td><td>${documentMoney(unitPrice)}</td><td>${documentMoney(amount)}</td></tr>`;
    }).join("");
    const emptyRow = `<tr><td class="pdf-empty-items" colspan="6">No line items are attached to this quotation.</td></tr>`;

    return `<article class="pdf-document-page" data-pdf-page="${pageIndex}"${pageIndex ? " hidden" : ""}>
      <header class="pdf-letterhead"><img src="Images/colorwaysLogo.jpg" alt="Colorways logo"><strong>COLORWAYS OFFICE AND SCHOOL SUPPLIES</strong><span>0521 Arnaldo Highway, Brgy. Santiago, General Trias City, Cavite</span><span>(046) 4873741 / 09660042202</span></header>
      ${isFirstPage ? `<section class="pdf-recipient"><strong>TO:</strong><strong>${esc(quotation.client)}</strong><span>${esc(quotation.contact)}</span><span>${esc(quotation.company)}</span><span>${esc(quotation.address)}</span></section>
      <div class="pdf-subject"><strong>SUBJECT: QUOTATION FOR REQUESTED ITEMS</strong><span>Date: ${esc(quotation.date)}<br>No.: QT-${esc(quotation.quotationNo)}</span></div>` : `<p class="pdf-continuation">QT-${esc(quotation.quotationNo)} · QUOTATION FOR REQUESTED ITEMS · continued</p>`}
      <hr class="pdf-reference-rule">
      <table class="pdf-line-items pdf-reference-table"><thead><tr><th>QTY</th><th>UOM</th><th>ITEM</th><th>DESCRIPTION</th><th>UNIT PRICE</th><th>TOTAL PRICE</th></tr></thead><tbody>${itemRows || emptyRow}</tbody></table>
      ${isLastPage ? `<p class="pdf-reference-nothing">**** NOTHING FOLLOWS ****</p>
      <section class="pdf-reference-total"><strong>TOTAL QUOTED PRICE:</strong><strong>${documentMoney(quotation.total)}</strong></section>
      <section class="pdf-reference-terms"><strong>TERMS AND CONDITIONS:</strong>${terms.map((term) => `<p>${esc(term)}</p>`).join("")}</section>
      <section class="pdf-reference-signature"><strong>RYUJI S. FLORENDO</strong><span>COLORWAYS OFFICE AND SCHOOL SUPPLIES</span></section>
      <p class="pdf-reference-generated">*** THIS IS SYSTEM GENERATED QUOTATION ***</p>` : ""}
      ${footerMarkup(pageIndex + 1, pageCount)}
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
    count.textContent = `${selectedIds.size} quotation${selectedIds.size === 1 ? "" : "s"} selected`;
    $("#delete-selected").disabled = selectedIds.size === 0;
    $("#apply-bulk-status").disabled = selectedIds.size === 0;
    $("#saved-deselect-all").hidden = selectedIds.size === 0;
    $("#delete-current").disabled = !quotation;
    $("#print-preview").disabled = !quotation;
    $("#edit-current").disabled = !quotation || !canEditQuotations();
    $("#preview-client").textContent = quotation?.client || "Select a quotation";
    $("#preview-number").textContent = quotation ? `QT-${quotation.quotationNo}` : "";
    renderApproval(quotation);
    renderPaper(quotation);
  }

  /* ---------- Download · approval · send via e-mail ---------- */

  const APPROVAL_TEXT = {
    none: "Approval: not requested",
    requested: "Approval: waiting for the administrator",
    approved: "Approval: approved",
    rejected: "Approval: rejected",
  };

  function renderApproval(quotation) {
    const approval = quotation ? quotation.approval : "none";
    const state = $("#approval-state");
    state.textContent = quotation
      ? `${APPROVAL_TEXT[approval] || ""}${quotation.approvalBy ? ` by ${quotation.approvalBy}` : ""}${quotation.sentTo ? ` · Sent to ${quotation.sentTo}` : ""}`
      : "";
    state.dataset.state = approval;

    $("#download-current").disabled = !quotation;
    const requestButton = $("#request-approval");
    requestButton.hidden = isAdmin;
    requestButton.disabled = !quotation || !["none", "rejected"].includes(approval);
    requestButton.textContent = approval === "requested" ? "Approval requested" : approval === "approved" ? "Approved" : "Request approval";
    $("#approve-current").hidden = !(isAdmin && approval === "requested");
    $("#reject-current").hidden = !(isAdmin && approval === "requested");
    $("#send-current").disabled = !quotation || !(isAdmin || approval === "approved");

    $("#approval-note").textContent = !quotation
      ? "Select a quotation to preview, edit, download or send it."
      : isAdmin
        ? "You can send this quotation directly. Employees need your approval first."
        : approval === "approved"
          ? "Approved. You can now send this quotation by e-mail."
          : approval === "requested"
            ? "Waiting for the administrator to approve. Send via email unlocks once it is approved."
            : approval === "rejected"
              ? "The administrator rejected the request. Edit the quotation, then request approval again."
              : "Request approval first. Send via email unlocks once the administrator approves.";
  }

  function replaceQuotation(updated) {
    const next = normaliseQuotation(updated, 0);
    const at = quotations.findIndex((item) => item.id === next.id);
    if (at >= 0) quotations[at] = next;
    render();
  }

  async function downloadCurrent(button) {
    const quotation = selectedQuotation();
    if (!quotation) return;
    button.disabled = true;
    try {
      await api.download("GET", `/quotations/${quotation.id}/pdf`, undefined, `Quotation-QT-${quotation.quotationNo}.pdf`);
      toast("Quotation downloaded.");
    } catch (error) {
      reportError(error);
    } finally {
      button.disabled = false;
    }
  }
  $("#download-current").addEventListener("click", (event) => downloadCurrent(event.currentTarget));
  $("#pdf-download").addEventListener("click", (event) => downloadCurrent(event.currentTarget));

  $("#request-approval").addEventListener("click", async () => {
    const quotation = selectedQuotation();
    if (!quotation) return;
    try {
      replaceQuotation((await api.post(`/quotations/${quotation.id}/request-approval`, {})).quotation);
      toast("Approval requested. The administrator was notified.");
    } catch (error) {
      reportError(error);
    }
  });

  $("#approve-current").addEventListener("click", async () => {
    const quotation = selectedQuotation();
    if (!quotation) return;
    try {
      replaceQuotation((await api.post(`/quotations/${quotation.id}/approval`, { decision: "approve" })).quotation);
      toast(`QT-${quotation.quotationNo} approved.`);
    } catch (error) {
      reportError(error);
    }
  });

  const decisionDialog = $("#decision-dialog");
  $("#reject-current").addEventListener("click", () => {
    const quotation = selectedQuotation();
    if (!quotation) return;
    $("#decision-label").textContent = `QT-${quotation.quotationNo} · ${quotation.company} · requested by ${quotation.createdBy}`;
    $("#decision-note").value = "";
    decisionDialog.showModal();
  });
  $("#decision-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const quotation = selectedQuotation();
    if (!quotation) return;
    try {
      replaceQuotation((await api.post(`/quotations/${quotation.id}/approval`, { decision: "reject", note: $("#decision-note").value.trim() })).quotation);
      decisionDialog.close();
      toast(`QT-${quotation.quotationNo} rejected.`);
    } catch (error) {
      reportError(error);
    }
  });

  const sendDialog = $("#send-dialog");
  $("#send-current").addEventListener("click", () => {
    const quotation = selectedQuotation();
    if (!quotation) return;
    $("#send-quotation-label").textContent = `QT-${quotation.quotationNo} · ${quotation.company} · ${money(quotation.total)}`;
    $("#send-to").value = quotation.sentTo || "";
    $("#send-message").value = "";
    $("#send-to-error").hidden = true;
    $("#send-to").removeAttribute("aria-invalid");
    sendDialog.showModal();
    $("#send-to").focus();
  });
  $("#send-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const quotation = selectedQuotation();
    const input = $("#send-to");
    const to = input.value.trim();
    const error = $("#send-to-error");
    if (!quotation) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      input.setAttribute("aria-invalid", "true");
      error.textContent = "Enter a valid email address.";
      error.hidden = false;
      input.focus();
      return;
    }
    const submit = $("#send-submit");
    submit.disabled = true;
    submit.textContent = "Sending…";
    try {
      replaceQuotation((await api.post(`/quotations/${quotation.id}/send`, { to, message: $("#send-message").value.trim() })).quotation);
      sendDialog.close();
      toast(`QT-${quotation.quotationNo} was e-mailed to ${to}.`, 4500);
    } catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = "Send";
    }
  });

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
    $("#saved-delete-message").textContent = `Quotation QT-${quotation.quotationNo} for ${quotation.company} will be moved to the Archive. An administrator can restore it or delete it permanently.`;
    deleteDialog.showModal();
  }

  async function deleteQuotation() {
    const target = quotations.findIndex((item) => item.id === deleteTargetId);
    if (target < 0) return;
    try {
      await api.del(`/quotations/${deleteTargetId}`);
    } catch (error) {
      deleteDialog.close();
      reportError(error);
      return;
    }
    quotations.splice(target, 1);
    if (selectedId === deleteTargetId) selectedId = quotations[0]?.id || null;
    deleteTargetId = null;
    deleteDialog.close();
    render();
    toast("Quotation moved to the Archive.");
  }

  $("#saved-search-form").addEventListener("submit", (event) => {
    event.preventDefault();
    searchTerm = searchInput.value;
    currentPage = 1;
    renderRows();
  });
  searchInput.addEventListener("input", () => {
    searchTerm = searchInput.value;
    currentPage = 1;
    renderRows();
  });
  sortSelect.addEventListener("change", () => {
    currentPage = 1;
    renderRows();
  });
  pagination.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-page]");
    if (!button || button.disabled) return;
    currentPage = Number(button.dataset.page);
    renderRows();
    const currentButton = pagination.querySelector('[aria-current="page"]');
    if (currentButton) currentButton.focus();
  });

  rows.addEventListener("click", (event) => {
    const checkbox = event.target.closest("[data-select-id]");
    if (checkbox) {
      event.stopPropagation();
      const id = String(checkbox.dataset.selectId);
      if (checkbox.checked) selectedIds.add(id);
      else selectedIds.delete(id);
      const row = checkbox.closest("tr[data-id]");
      row.classList.toggle("is-selected", checkbox.checked);
      row.setAttribute("aria-selected", String(checkbox.checked));
      syncSelectAll(visibleQuotations());
      renderSelection();
      return;
    }
    const statusButton = event.target.closest('[data-action="status"]');
    if (statusButton) {
      openStatus(statusButton.dataset.id);
      return;
    }
    const row = event.target.closest("tr[data-id]");
    if (row) {
      const id = row.dataset.id;
      selectedId = id;
      if (selectedIds.has(id)) selectedIds.delete(id);
      else selectedIds.add(id);
      render();
    }
  });
  $("#saved-select-all").addEventListener("change", (event) => {
    visibleQuotations().forEach((quotation) => {
      const id = String(quotation.id);
      if (event.target.checked) selectedIds.add(id);
      else selectedIds.delete(id);
    });
    render();
  });
  rows.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && event.target.matches("tr[data-id]")) {
      event.preventDefault();
      const id = event.target.dataset.id;
      selectedId = id;
      if (selectedIds.has(id)) selectedIds.delete(id);
      else selectedIds.add(id);
      render();
    }
  });

  $("#saved-deselect-all").addEventListener("click", () => {
    selectedIds.clear();
    render();
  });

  $("#status-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const quotation = selectedQuotation();
    if (!quotation) return;
    const newStatus = $("#status-value").value;
    if (quotation.status === "Ordered" && newStatus !== "Ordered") {
      const confirmed = await askConfirm({
        title: "Are you sure you want to change the status of this quotation?",
        message: "Changing the status of a quotation that is currently marked as Ordered may affect the sales records associated with it.\n\nDo you want to proceed?",
        confirmText: "Proceed",
        cancelText: "Cancel",
        danger: true,
      });
      if (!confirmed) {
        $("#status-value").value = quotation.status;
        return;
      }
    }
    try {
      const payload = { status: newStatus };
      if (quotation.status === "Ordered" && newStatus !== "Ordered") payload.confirmed = true;
      quotation.status = (await api.patch(`/quotations/${quotation.id}/status`, payload)).status;
    } catch (error) {
      reportError(error);
      return;
    }
    statusDialog.close();
    render();
    toast("Quotation status updated.");
  });

  $("#delete-selected").addEventListener("click", async () => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const confirmed = await askConfirm({
      title: "Archive selected quotations?",
      message: `Archive ${ids.length} selected ${ids.length === 1 ? "quotation" : "quotations"}?`,
      confirmText: "Archive",
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.post("/bulk", { operation: "quotation_delete", ids });
    } catch (error) {
      reportError(error);
      return;
    }
    selectedIds.clear();
    quotations = quotations.filter((quotation) => !ids.includes(String(quotation.id)));
    if (selectedId && !quotations.some((quotation) => quotation.id === selectedId)) selectedId = quotations[0]?.id || null;
    render();
    toast(`${ids.length} ${ids.length === 1 ? "quotation" : "quotations"} moved to the Archive.`);
  });

  $("#apply-bulk-status").addEventListener("click", async () => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const status = $("#saved-bulk-status").value;
    const confirmed = await askConfirm({
      title: "Change selected quotation statuses?",
      message: `Change ${ids.length} selected ${ids.length === 1 ? "quotation" : "quotations"} to ${status}?`,
      confirmText: "Apply",
    });
    if (!confirmed) return;
    try {
      await api.post("/bulk", { operation: "quotation_status", ids, status, confirmed: true });
    } catch (error) {
      reportError(error);
      return;
    }
    selectedIds.clear();
    const data = await api.get("/quotations");
    quotations = data.quotations.map(normaliseQuotation).filter(Boolean);
    selectedId = visibleQuotations()[0]?.id || null;
    render();
    toast(`${ids.length} quotation ${ids.length === 1 ? "status" : "statuses"} updated.`);
  });
  $("#delete-current").addEventListener("click", () => selectedId && askDelete(selectedId));
  $("#edit-current").addEventListener("click", () => {
    if (selectedIds.size > 1) {
      toast("Select only one quotation to edit.");
      return;
    }
    const quotation = selectedQuotation();
    if (!quotation) return;
    try {
      sessionStorage.setItem("colorways.quotation.edit", JSON.stringify(quotation));
      window.location.href = "quotation.php";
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

  if (!isAdmin) $("#th-action").remove();
  render();
  Promise.all([api.get("/quotations"), api.get("/settings/footer"), api.get("/settings/terms")])
    .then(([q, f, t]) => {
      quotations = q.quotations.map(normaliseQuotation).filter(Boolean);
      footer = f.footer;
      terms = Array.isArray(t.terms) && t.terms.length ? t.terms : DEFAULT_TERMS;
      selectedId = visibleQuotations()[0]?.id || null;
      if (notificationTarget) {
        const visible = visibleQuotations();
        const index = visible.findIndex((quotation) => quotation.id === notificationTarget.id);
        const pageCount = Math.max(1, Math.ceil(visible.length / MAX_QUOTATIONS_PER_PAGE));
        for (let page = 1; index >= 0 && page <= pageCount; page += 1) {
          const { start, end } = pageRange(page, visible.length, pageCount);
          if (index >= start && index < end) {
            currentPage = page;
            break;
          }
        }
      }
    })
    .catch((error) => reportError(error))
    .finally(() => {
      loaded = true;
      render();
      const target = notificationTarget;
      notificationTarget = null;
      if (target) {
        const row = [...rows.querySelectorAll("tr[data-id]")].find((item) => item.dataset.id === target.id);
        app.highlightNotification(row);
      }
    });
})();