"""Regression checks for long quotation PDF footers."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pdfgen
from pdfgen import (A4, _Numbered, _footer_bottom_margin, _footer_text_lines,
                    build_logs_pdf, build_pdf, mm, money, pdfmetrics)


def check(name, condition):
    if not condition:
        raise AssertionError(name)
    print("PASS", name)


check("quotation money uses an explicit PHP currency code", money(1234.5) == "PHP 1,234.50")
log_pdf = build_logs_pdf([{
    "employee": "A&B <Manager>", "at": "2026-12-03T15:24:00Z", "category": "Settings",
    "activity": "Updated footer", "module": "Account & Settings",
    "detail": "First line <checked>\n" + ("Long detail text that wraps cleanly. " * 180),
}])
check("activity log PDF handles escaped multi-line details", log_pdf.startswith(b"%PDF-") and len(log_pdf) > 2000)


long_text = "Footer: " + "W" * 293
max_width = A4[0] - 36 * mm
lines = _footer_text_lines(long_text, max_width)
check("300-character footer is fully wrapped", "".join(lines) == long_text and len(lines) > 1)
check("wrapped footer lines fit between page margins",
      all(pdfmetrics.stringWidth(line, "Helvetica", 8) <= max_width for line in lines))

quotation = {
    "quotationNo": "FOOTER-CHECK", "client": "Example Client", "date": "November 27, 2026",
    "company": "Example Co", "address": "—", "mobile": "", "designation": "",
    "items": [{"qty": 1, "uom": "ea", "name": "Test item", "description": "", "brand": "",
               "unitPrice": 1, "amount": 1}],
    "total": 1,
}
original_paragraph = pdfgen.Paragraph
paragraph_text = []


def capture_paragraph(text, style):
    paragraph_text.append(text)
    return original_paragraph(text, style)


pdfgen.Paragraph = capture_paragraph
try:
    custom_terms = ["1. Prices are valid for fourteen days.", "2. Delivery is subject to availability."]
    terms_pdf = build_pdf(quotation, terms=custom_terms)
finally:
    pdfgen.Paragraph = original_paragraph
check("quotation PDF uses the configured terms", terms_pdf.startswith(b"%PDF-")
      and all(term in paragraph_text for term in custom_terms))

original_draw_footer = _Numbered._draw_footer


def capture_footer(self, total):
    rendered = []
    for method_name in ("drawString", "drawCentredString", "drawRightString"):
        original = getattr(self, method_name)

        def capture(x, y, text, _method=method_name, _original=original):
            rendered.append((_method, x, y, text))
            return _original(x, y, text)

        setattr(self, method_name, capture)
    original_draw_footer(self, total)
    capture_footer.calls.extend(rendered)


capture_footer.calls = []
_Numbered._draw_footer = capture_footer
try:
    for alignment, expected_method in (("left", "drawString"),
                                       ("center", "drawCentredString"),
                                       ("right", "drawRightString")):
        for page_numbers in (False, True):
            capture_footer.calls = []
            footer = {"text": long_text, "align": alignment, "pageNumbers": page_numbers}
            pdf = build_pdf(quotation, footer)
            check(f"{alignment} footer PDF generated with pageNumbers={page_numbers}", pdf.startswith(b"%PDF-"))
            custom = [row for row in capture_footer.calls if row[3] != "Page 1 of 1"]
            ordered_custom = sorted(custom, key=lambda row: row[2], reverse=True)
            check(f"{alignment} footer text fully rendered with pageNumbers={page_numbers}",
                  all(row[0] == expected_method for row in custom)
                  and "".join(row[3] for row in ordered_custom) == long_text)
            page_rows = [row for row in capture_footer.calls if row[3] == "Page 1 of 1"]
            check(f"page number visibility matches setting ({alignment}, {page_numbers})",
                  bool(page_rows) == page_numbers)
            if page_numbers:
                check(f"page number remains below footer text ({alignment})",
                      page_rows[0][2] < min(row[2] for row in custom))
            rows = len(lines) + int(page_numbers)
            top_baseline = (12 + 4 * (rows - 1)) * mm
            check(f"footer content area reserves wrapped lines ({alignment}, {page_numbers})",
                  _footer_bottom_margin(footer) >= top_baseline + 4 * mm)
finally:
    _Numbered._draw_footer = original_draw_footer
