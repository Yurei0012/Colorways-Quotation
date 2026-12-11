"""Builds the quotation PDF (the same layout as the on-screen document). Used for Download and for e-mail attachments."""
import io
import os
from datetime import datetime, timezone
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import HRFlowable, Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

LOGO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "Images", "colorwaysLogo.jpg")
COMPANY = "COLORWAYS OFFICE AND SCHOOL SUPPLIES"
ADDRESS = "0521 Arnaldo Highway, Brgy. Santiago, General Trias City, Cavite"
PHONES = "(046) 4873741 / 09660042202"
TERMS = ["1. Prices quoted herein are valid for thirty (30) days from the date of this quotation unless otherwise stated.",
         "2. Delivery lead time is 1-3 days depending on order volume, and may take up to 7 days for bulk orders."]


def _footer_text_lines(text, max_width):
    """Wrap footer text at glyph boundaries so no rendered line exceeds the page width."""
    font, size = "Helvetica", 8
    result = []
    for paragraph in (str(text).splitlines() or [str(text)]):
        line = ""
        for char in paragraph:
            if line and pdfmetrics.stringWidth(line + char, font, size) > max_width:
                result.append(line)
                line = char
            else:
                line += char
        if line or not paragraph:
            result.append(line)
    return result


def _footer_bottom_margin(footer):
    footer = footer or {}
    text_lines = _footer_text_lines(footer.get("text", ""), A4[0] - 36 * mm) if footer.get("text") else []
    rows = len(text_lines) + int(bool(footer.get("pageNumbers")))
    return max(24 * mm, (12 + 4 * rows) * mm)


def money(value):
    return f"PHP {float(value or 0):,.2f}"


def _logo():
    from PIL import Image as PILImage

    with PILImage.open(LOGO) as source:
        img = source.convert("RGBA")
    w, h = img.size
    ch = int(w * 462 / 900)
    if h > ch:
        top = int((h - ch) * 0.443)
        img = img.crop((0, top, w, top + ch))
    buf = io.BytesIO()
    img.save(buf, "PNG")
    buf.seek(0)
    width = 60 * mm
    flow = Image(buf, width=width, height=width * img.size[1] / img.size[0], mask="auto")
    flow.hAlign = "CENTER"
    return flow


class _Numbered(rl_canvas.Canvas):
    footer = None

    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self._pages = []

    def showPage(self):
        self._pages.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total = len(self._pages)
        for state in self._pages:
            self.__dict__.update(state)
            self._draw_footer(total)
            super().showPage()
        super().save()

    def _draw_footer(self, total):
        f = self.footer or {}
        text_lines = _footer_text_lines(f.get("text", ""), A4[0] - 36 * mm) if f.get("text") else []
        page_numbers = bool(f.get("pageNumbers"))
        if not text_lines and not page_numbers:
            return
        self.setFont("Helvetica", 8)
        self.setFillColor(colors.HexColor("#6b7280"))
        align = f.get("align", "center")
        x = {"left": 18 * mm, "center": A4[0] / 2, "right": A4[0] - 18 * mm}[align]
        draw = {"left": self.drawString, "center": self.drawCentredString, "right": self.drawRightString}[align]
        y = 12 * mm
        if page_numbers:
            draw(x, y, f"Page {self._pageNumber} of {total}")
            y += 4 * mm
        for line in reversed(text_lines):
            draw(x, y, line)
            y += 4 * mm


def build_pdf(q, footer=None, client=None, terms=None):
    client = client or {}
    mono = ParagraphStyle("mono", fontName="Courier", fontSize=8.5, leading=11)
    bold = ParagraphStyle("bold", parent=mono, fontName="Courier-Bold")
    center = ParagraphStyle("c", parent=mono, alignment=TA_CENTER)
    center_b = ParagraphStyle("cb", parent=center, fontName="Helvetica-Bold", fontSize=11, leading=14)
    right = ParagraphStyle("r", parent=mono, alignment=TA_RIGHT)
    p = lambda text, style=mono: Paragraph(escape(str(text)).replace("\n", "<br/>"), style)

    story = []
    logo = _logo()
    if logo:
        story.append(logo)
    story += [p(COMPANY, center_b), p(ADDRESS, center), p(PHONES, center), Spacer(1, 8 * mm), p("TO:", bold), p(q["client"], bold)]
    for line in (q.get("designation"), q.get("company"), q.get("address") if q.get("address") != "—" else "",
                 f"TIN: {client['tinNumber']}" if client.get("tinNumber") else "",
                 " / ".join(x for x in (q.get("mobile"), client.get("landline")) if x)):
        if line:
            story.append(p(line))
    story.append(Spacer(1, 4 * mm))
    head = Table([[p("SUBJECT: QUOTATION FOR REQUESTED ITEMS", bold), p(f"Date: {q['date']}\nNo.: QT-{q['quotationNo']}", right)]],
                 colWidths=[110 * mm, 64 * mm])
    head.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)]))
    story += [head, Spacer(1, 2 * mm), HRFlowable(width="100%", thickness=0.6, dash=(2, 2), color=colors.HexColor("#444444"))]

    rows = [[p(h, bold) for h in ("QTY", "UOM", "ITEM", "DESCRIPTION", "UNIT PRICE", "TOTAL PRICE")]]
    for it in q["items"]:
        code = f" [{it['sku']}]" if it.get("sku") else ""
        rows.append([p(it["qty"]), p(it["uom"] or "—"), p(f"{it['name']}{code}"),
                     p(it["description"] or it["brand"] or "—"),
                     p(money(it["unitPrice"]), right), p(money(it["amount"]), right)])
    table = Table(rows, colWidths=[11 * mm, 14 * mm, 32 * mm, 54 * mm, 31 * mm, 32 * mm], repeatRows=1)
    table.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEABOVE", (0, 0), (-1, 0), 0.6, colors.HexColor("#444444"), None, (2, 2)),
                               ("LINEBELOW", (0, 0), (-1, 0), 0.6, colors.HexColor("#444444"), None, (2, 2)),
                               ("LEFTPADDING", (0, 0), (-1, -1), 2), ("RIGHTPADDING", (0, 0), (-1, -1), 2),
                               ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]))
    story += [table, Spacer(1, 3 * mm), p("**** NOTHING FOLLOWS ****", center), Spacer(1, 4 * mm),
              HRFlowable(width="100%", thickness=0.6, dash=(2, 2), color=colors.HexColor("#444444")),
              p(f"TOTAL QUOTED PRICE:   {money(q['total'])}", ParagraphStyle("t", parent=bold, alignment=TA_RIGHT))]
    if q.get("discountTotal", 0):
        names = ", ".join(str(p.get("name", "")) for p in q.get("promotions", []) if p.get("name"))
        story += [p(f"Subtotal: {money(q.get('subtotal', q['total']))}", ParagraphStyle("d", parent=bold, alignment=TA_RIGHT)),
                  p(f"Discount: {money(q['discountTotal'])}", ParagraphStyle("d", parent=bold, alignment=TA_RIGHT))]
        if names:
            story.append(p(f"Applied offers: {names}", ParagraphStyle("d", parent=bold, alignment=TA_RIGHT)))
    story.append(Spacer(1, 6 * mm))
    terms = TERMS if terms is None else terms
    story.append(KeepTogether([p("TERMS AND CONDITIONS:", bold), Spacer(1, 2 * mm)] + [p(t) for t in terms] + [
        Spacer(1, 10 * mm), p("RYUJI S. FLORENDO", bold), p(COMPANY), Spacer(1, 10 * mm),
        p("*** THIS IS SYSTEM GENERATED QUOTATION ***", center)]))

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=14 * mm,
                            bottomMargin=_footer_bottom_margin(footer),
                            title=f"Quotation QT-{q['quotationNo']}", author="Colorways")
    canvas_cls = type("FooterCanvas", (_Numbered,), {"footer": footer})
    doc.build(story, canvasmaker=canvas_cls)
    return buf.getvalue()


def build_sales_pdf(report):
    """Create a printable sales report from the existing sales report data."""
    from reportlab.lib.styles import getSampleStyleSheet

    summary = report["summary"]
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle("SalesTitle", parent=styles["Title"], fontSize=18, leading=22, alignment=TA_CENTER,
                              textColor=colors.HexColor("#25364a"), spaceAfter=3 * mm))
    styles.add(ParagraphStyle("SalesSection", parent=styles["Heading2"], fontSize=12, leading=15,
                              textColor=colors.HexColor("#25364a"), spaceBefore=5 * mm, spaceAfter=2 * mm))
    styles.add(ParagraphStyle("SalesCell", parent=styles["BodyText"], fontSize=8, leading=10))
    styles.add(ParagraphStyle("SalesCellRight", parent=styles["SalesCell"], alignment=TA_RIGHT))

    def cell(value, right=False):
        return Paragraph(escape(str(value)), styles["SalesCellRight" if right else "SalesCell"])

    def amount(value):
        return f"P{float(value or 0):,.2f}"

    start, end = report["range"]["from"], report["range"]["to"]
    period = f"{start or 'Beginning'} to {end or 'Present'}" if start or end else "All time"
    generated = datetime.now(timezone.utc).strftime("%d %b %Y, %H:%M UTC")
    story = [
        Paragraph("Sales Report", styles["SalesTitle"]),
        Paragraph(f"Generated: {generated}<br/>Reporting period: {escape(period)}", styles["SalesCell"]),
        Spacer(1, 3 * mm),
        Paragraph("Sales Summary", styles["SalesSection"]),
    ]

    summary_rows = [
        ["Gross sales", amount(summary["revenue"])],
        ["Ordered quotations", f"{summary['orders']:,}"],
        ["Units sold", f"{summary['units']:,}"],
        ["Sales this month", f"{amount(summary['thisMonth']['revenue'])} · {summary['thisMonth']['orders']:,} orders"],
    ]
    summary_table = Table([[cell(label), cell(value, True)] for label, value in summary_rows],
                          colWidths=[90 * mm, 84 * mm])
    summary_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f5f7fa")),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor("#dce2e8")),
        ("LEFTPADDING", (0, 0), (-1, -1), 7), ("RIGHTPADDING", (0, 0), (-1, -1), 7),
        ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(summary_table)

    story.append(Paragraph("Sales by Item", styles["SalesSection"]))
    item_rows = [[cell(value) for value in ("Item", "SKU", "Units sold", "Sales")]]
    item_rows.extend([[cell(item["name"]), cell(item["sku"] or "—"), cell(f"{item['units']:,}"),
                       cell(amount(item["revenue"]), True)] for item in report["items"]])
    if not report["items"]:
        item_rows.append([cell("No ordered quotation items for this period."), cell(""), cell(""), cell("")])
    item_table = Table(item_rows, colWidths=[76 * mm, 35 * mm, 29 * mm, 34 * mm], repeatRows=1)
    item_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eaf1f7")),
        ("LINEBELOW", (0, 0), (-1, 0), 0.7, colors.HexColor("#9aa9b8")),
        ("LINEBELOW", (0, 0), (-1, -1), 0.35, colors.HexColor("#e1e5e9")),
        ("ALIGN", (2, 0), (-1, -1), "RIGHT"), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 5), ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    story.append(item_table)

    story.append(Paragraph("Ordered Quotations", styles["SalesSection"]))
    order_rows = [[cell(value) for value in ("Date", "Quotation", "Client", "Status", "Total")]]
    order_rows.extend([
        [cell(order["date"]), cell(f"QT-{order['quotationNo']}"), cell(order["company"] or order["client"]),
         cell(order["status"]), cell(amount(order["total"]), True)]
        for order in report["orders"]
    ])
    if not report["orders"]:
        order_rows.append([cell("No ordered quotations for this period."), cell(""), cell(""), cell(""), cell("")])
    order_table = Table(order_rows, colWidths=[25 * mm, 28 * mm, 67 * mm, 28 * mm, 26 * mm], repeatRows=1)
    order_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eaf1f7")),
        ("LINEBELOW", (0, 0), (-1, 0), 0.7, colors.HexColor("#9aa9b8")),
        ("LINEBELOW", (0, 0), (-1, -1), 0.35, colors.HexColor("#e1e5e9")),
        ("ALIGN", (-1, 0), (-1, -1), "RIGHT"), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 4), ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    story.append(order_table)

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm,
                            topMargin=16 * mm, bottomMargin=20 * mm, title="Sales Report", author="Colorways")
    canvas_cls = type("SalesCanvas", (_Numbered,), {"footer": {"pageNumbers": True}})
    doc.build(story, canvasmaker=canvas_cls)
    return buf.getvalue()


def build_logs_pdf(entries):
    styles = {
        "title": ParagraphStyle("LogTitle", fontName="Helvetica-Bold", fontSize=19, leading=23,
                                textColor=colors.HexColor("#25364a"), spaceAfter=4),
        "summary": ParagraphStyle("LogSummary", fontName="Helvetica", fontSize=9, leading=12,
                                  textColor=colors.HexColor("#596579"), spaceAfter=15),
        "entry": ParagraphStyle("LogEntry", fontName="Helvetica-Bold", fontSize=11, leading=14,
                                textColor=colors.HexColor("#25364a"), spaceAfter=4),
        "meta": ParagraphStyle("LogMeta", fontName="Helvetica", fontSize=8.5, leading=12,
                               textColor=colors.HexColor("#596579"), spaceAfter=7),
        "detail": ParagraphStyle("LogDetail", fontName="Helvetica", fontSize=9.5, leading=13,
                                 textColor=colors.HexColor("#30343b"), spaceAfter=8),
    }

    def paragraph_text(value):
        return escape(str(value or "")).replace("\r\n", "\n").replace("\r", "\n").replace("\n", "<br/>")

    generated = datetime.now(timezone.utc).strftime("%B %d, %Y %I:%M %p UTC")
    story = [
        Paragraph("Activity Log Export", styles["title"]),
        Paragraph(f"{len(entries)} entries · Exported {generated}", styles["summary"]),
    ]

    for number, entry in enumerate(entries, start=1):
        timestamp = datetime.strptime(entry["at"], "%Y-%m-%dT%H:%M:%SZ").strftime("%B %d, %Y %I:%M:%S %p UTC")
        story.append(KeepTogether([
            Paragraph(f"{number:02d}. {paragraph_text(entry['activity'])}", styles["entry"]),
            Paragraph(
                f"<b>Employee:</b> {paragraph_text(entry['employee'])} &nbsp;&nbsp; "
                f"<b>Date and time:</b> {timestamp}<br/>"
                f"<b>Category:</b> {paragraph_text(entry['category'] or 'Other')} &nbsp;&nbsp; "
                f"<b>Module:</b> {paragraph_text(entry['module'])}",
                styles["meta"],
            ),
        ]))
        details = entry.get("detail") or "No further details recorded."
        story.append(Paragraph(f"<b>Details:</b><br/>{paragraph_text(details)}", styles["detail"]))
        story.append(HRFlowable(width="100%", thickness=0.4, color=colors.HexColor("#dce2e8"),
                                spaceBefore=2, spaceAfter=10))

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm,
                            topMargin=18 * mm, bottomMargin=22 * mm,
                            title="Activity Log Export", author="Colorways")
    canvas_cls = type("LogCanvas", (_Numbered,), {"footer": {"pageNumbers": True}})
    doc.build(story, canvasmaker=canvas_cls)
    return buf.getvalue()
