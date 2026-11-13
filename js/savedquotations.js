/* Saved Quotations — searchable list, status editing, and document preview. */
(() => {
  "use strict";

  const app = window.Colorways;
  if (!app) return;

  const { $, escapeHtml, toast, api, reportError, isAdmin } = app;
  const canEditQuotations = () => {
    const session = window.ColorwaysAuth && window.ColorwaysAuth.session();
    return Boolean(session && (session.role === "admin" || session.access?.quotation));
  };
  // Every quotation has two statuses. STATUS follows the approval decision and e-mailing by itself
  // (Pending, Approved, Rejected, Sent). The DELIVERY status is set only by the administrator, in "Edit Status".
  const STATUSES = ["Pending", "Approved", "Rejected", "Sent"];
  const DELIVERY_STATUSES = ["Delivered", "Cancelled"];

  /** Staff can't edit once approval is requested or given, or once it was sent / delivered / cancelled; the administrator always can. */
  function editLockReason(quotation) {
    if (!quotation || isAdmin) return "";
    if (quotation.approval === "requested") return "Locked: approval was requested. Only the administrator can edit it now.";
    if (quotation.approval === "approved") return "Locked: the administrator approved it. Only the administrator can edit it now.";
    if (quotation.status === "Sent") return "Locked: it was already sent to the client. Only the administrator can edit it.";
    if (quotation.deliveryStatus) return `Locked: this quotation is ${quotation.deliveryStatus.toLowerCase()}. Only the administrator can edit it.`;
    return "";
  }

  /** Printing and downloading unlock once the administrator approves the quotation (the administrator can always). */
  const canPrint = (quotation) => Boolean(quotation) && (isAdmin || quotation.approval === "approved");
  const PRINT_LOCK_NOTE = "Printing and downloading unlock after the administrator approves this quotation.";
  let footer = null; // PDF footer chosen in Settings
  let loaded = false;

  function normaliseQuotation(quotation, index) {
    if (!quotation || typeof quotation !== "object") return null;
    return {
      ...quotation,
      id: String(quotation.id || `quotation-${index + 1}`),
      company: String(quotation.company || "—"),
      status: STATUSES.includes(quotation.status) ? quotation.status : "Pending",
      deliveryStatus: DELIVERY_STATUSES.includes(quotation.deliveryStatus) ? quotation.deliveryStatus : "",
      total: Number(quotation.total) || 0,
      items: Array.isArray(quotation.items) ? quotation.items.filter((item) => item && typeof item === "object") : [],
      pdfPageCount: 0,
    };
  }

  let quotations = [];
  let selectedId = null;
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
      quotation.createdBy, quotation.status, quotation.deliveryStatus, dateLabel(quotation.savedDate),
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
      rows.innerHTML = `<tr><td class="saved-empty" colspan="${isAdmin ? 7 : 6}">${!loaded ? "Loading quotations…" : quotations.length ? "No quotations match your search." : "No saved quotations yet."}</td></tr>`;
      return;
    }

    rows.innerHTML = visible.map((quotation) => `
      <tr class="saved-row${quotation.id === selectedId ? " is-selected" : ""}" data-id="${esc(quotation.id)}" tabindex="0" aria-selected="${quotation.id === selectedId}">
        <td>${esc(quotation.quotationNo)}</td>
        <td>${esc(quotation.company)}</td>
        <td><span class="saved-stamp"><span>${dateLabel(quotation.savedDate)}</span><span>${timeLabel(quotation.savedDate)}</span></span></td>
        <td>${esc(quotation.createdBy)}</td>
        <td><span class="saved-statuses"><span class="saved-status saved-status--${quotation.status.toLowerCase().replaceAll(" ", "-")}">${esc(quotation.status)}</span>${quotation.deliveryStatus ? `<span class="saved-status saved-status--${quotation.deliveryStatus.toLowerCase()}">${esc(quotation.deliveryStatus)}</span>` : ""}</span></td>
        <td class="saved-amount">${money(quotation.total)}</td>
        ${isAdmin ? `<td><button class="saved-edit-status" type="button" data-action="status" data-id="${esc(quotation.id)}"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m10.8 2.2 3 3L5.2 13.8l-3.4.8.8-3.4z"/><path d="m9.5 3.5 3 3"/></svg> Edit Status</button></td>` : ""}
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
        <header class="saved-document-brand"><img src="Images/colorwaysLogo.jpg" alt="Colorways logo"><strong>COLORWAYS OFFICE AND SCHOOL SUPPLIES</strong><span>0521 Arnaldo Highway, Brgy. Santiago, General Trias City, Cavite</span><span>(046) 4873741 / 09660042202</span></header>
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
      return `<tr><td>${quantity}</td><td>${esc(item.uom || "—")}</td><td>${esc(item.name || item.description || "Item")}</td><td>${esc(item.description || item.brand || "—")}</td><td>${documentMoney(unitPrice)}</td><td>${documentMoney(amount)}</td></tr>`;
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
      <section class="pdf-reference-terms"><strong>TERMS AND CONDITIONS:</strong><p>1. Prices quoted herein are valid for thirty (30) days from the date of this quotation unless otherwise stated.</p><p>2. Delivery lead time is 1-3 days depending on order volume, and may take up to 7 days for bulk orders.</p></section>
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
    count.textContent = quotation ? "1 quotation selected" : "0 quotations selected";
    $("#delete-selected").disabled = !quotation;
    $("#delete-current").disabled = !quotation;
    $("#print-preview").disabled = !canPrint(quotation);
    $("#print-preview").title = quotation && !canPrint(quotation) ? PRINT_LOCK_NOTE : "";
    const lock = editLockReason(quotation);
    $("#edit-current").disabled = !quotation || !canEditQuotations() || Boolean(lock);
    $("#edit-current").title = lock;
    $("#request-revision").hidden = isAdmin;   // the administrator edits directly; this is for staff to ask the admin for a change
    $("#request-revision").disabled = !quotation;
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

    $("#download-current").disabled = !canPrint(quotation);
    $("#download-current").title = quotation && !canPrint(quotation) ? PRINT_LOCK_NOTE : "";
    const requestButton = $("#request-approval");
    requestButton.hidden = isAdmin;
    requestButton.disabled = !quotation || !["none", "rejected"].includes(approval) || Boolean(quotation.deliveryStatus);
    requestButton.textContent = approval === "requested" ? "Approval requested" : approval === "approved" ? "Approved" : "Request approval";
    $("#approve-current").hidden = !(isAdmin && approval === "requested");
    $("#reject-current").hidden = !(isAdmin && approval === "requested");
    $("#send-current").disabled = !quotation || !(isAdmin || approval === "approved");

    $("#approval-note").textContent = lock_note(quotation, approval);
  }

  function lock_note(quotation, approval) {
    const lock = editLockReason(quotation);
    return lock ? `${lock} ${base_note(quotation, approval)}` : base_note(quotation, approval);
  }

  function base_note(quotation, approval) {
    return !quotation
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
    if (!["Approved", "Sent"].includes(quotation.status)) {
      toast("Only an approved quotation can be marked Delivered or Cancelled.", 4500);
      return;
    }
    selectedId = id;
    $("#status-quotation-label").textContent = `Quotation QT-${quotation.quotationNo} · ${quotation.company} · now ${quotation.deliveryStatus || "no delivery status yet"}`;
    $("#status-value").value = quotation.deliveryStatus || "Delivered";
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

  $("#status-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const quotation = selectedQuotation();
    if (!quotation) return;
    try {
      quotation.deliveryStatus = (await api.patch(`/quotations/${quotation.id}/status`, { status: $("#status-value").value })).status;
    } catch (error) {
      reportError(error);
      return;
    }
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
  $("#revision-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const quotation = selectedQuotation();
    const note = $("#revision-message").value.trim();
    if (!quotation || !note) return;
    try {
      await api.post(`/quotations/${quotation.id}/revision`, { note });
    } catch (error) {
      reportError(error);
      return;
    }
    quotation.revisionRequest = note;
    revisionDialog.close();
    toast("Revision request saved.");
  });

  $("#delete-selected").addEventListener("click", () => selectedId && askDelete(selectedId));
  $("#delete-current").addEventListener("click", () => selectedId && askDelete(selectedId));
  $("#edit-current").addEventListener("click", () => {
    const quotation = selectedQuotation();
    if (!quotation) return;
    const lock = editLockReason(quotation);
    if (lock) { toast(lock, 4500); return; }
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
  Promise.all([api.get("/quotations"), api.get("/settings/footer")])
    .then(([q, f]) => {
      quotations = q.quotations.map(normaliseQuotation).filter(Boolean);
      footer = f.footer;
      selectedId = visibleQuotations()[0]?.id || null;
    })
    .catch((error) => reportError(error))
    .finally(() => { loaded = true; render(); });
})();