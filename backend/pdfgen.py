"""Builds the quotation PDF (the same layout as the on-screen document). Used for Download and for e-mail attachments."""
import io
import os
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import HRFlowable, Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

LOGO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "Images", "colorwaysLogo.jpg")
COMPANY = "COLORWAYS OFFICE AND SCHOOL SUPPLIES"
ADDRESS = "0521 Arnaldo Highway, Brgy. Santiago, General Trias City, Cavite"
PHONES = "(046) 4873741 / 09660042202"
TERMS = ["1. Prices quoted herein are valid for thirty (30) days from the date of this quotation unless otherwise stated.",
         "2. Delivery lead time is 1-3 days depending on order volume, and may take up to 7 days for bulk orders."]


def money(value):
    return f"P{float(value or 0):,.2f}"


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
        lines = ([f["text"]] if f.get("text") else []) + ([f"Page {self._pageNumber} of {total}"] if f.get("pageNumbers") else [])
        if not lines:
            return
        self.setFont("Helvetica", 8)
        self.setFillColor(colors.HexColor("#6b7280"))
        align = f.get("align", "center")
        x = {"left": 18 * mm, "center": A4[0] / 2, "right": A4[0] - 18 * mm}[align]
        draw = {"left": self.drawString, "center": self.drawCentredString, "right": self.drawRightString}[align]
        y = 12 * mm
        for line in reversed(lines):
            draw(x, y, line[:160])
            y += 4 * mm


def build_pdf(q, footer=None, client=None):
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
        rows.append([p(it["qty"]), p(it["uom"] or "—"), p(it["name"]), p(it["description"] or it["brand"] or "—"),
                     p(money(it["unitPrice"]), right), p(money(it["amount"]), right)])
    table = Table(rows, colWidths=[11 * mm, 14 * mm, 32 * mm, 54 * mm, 31 * mm, 32 * mm], repeatRows=1)
    table.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEABOVE", (0, 0), (-1, 0), 0.6, colors.HexColor("#444444"), None, (2, 2)),
                               ("LINEBELOW", (0, 0), (-1, 0), 0.6, colors.HexColor("#444444"), None, (2, 2)),
                               ("LEFTPADDING", (0, 0), (-1, -1), 2), ("RIGHTPADDING", (0, 0), (-1, -1), 2),
                               ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]))
    story += [table, Spacer(1, 3 * mm), p("**** NOTHING FOLLOWS ****", center), Spacer(1, 4 * mm),
              HRFlowable(width="100%", thickness=0.6, dash=(2, 2), color=colors.HexColor("#444444")),
              p(f"TOTAL QUOTED PRICE:   {money(q['total'])}", ParagraphStyle("t", parent=bold, alignment=TA_RIGHT)), Spacer(1, 6 * mm)]
    story.append(KeepTogether([p("TERMS AND CONDITIONS:", bold), Spacer(1, 2 * mm)] + [p(t) for t in TERMS] + [
        Spacer(1, 10 * mm), p("RYUJI S. FLORENDO", bold), p(COMPANY), Spacer(1, 10 * mm),
        p("*** THIS IS SYSTEM GENERATED QUOTATION ***", center)]))

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=14 * mm, bottomMargin=24 * mm,
                            title=f"Quotation QT-{q['quotationNo']}", author="Colorways")
    canvas_cls = type("FooterCanvas", (_Numbered,), {"footer": footer})
    doc.build(story, canvasmaker=canvas_cls)
    return buf.getvalue()
