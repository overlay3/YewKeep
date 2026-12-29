"""Builds the free grave opening request form as a fillable one-page PDF (US Letter).

Run: python3 tools/forms/grave_opening_form.py site/public/assets/resources/grave-opening-request-form.pdf
The Word version is built by grave_opening_form_docx.js from the same field list (fields.json).
"""
import json
import os
import sys

from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import letter
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

HERE = os.path.dirname(os.path.abspath(__file__))
# Print cuts of the brand typefaces, made by brand/build.py.
FONTS = os.path.join(os.path.dirname(os.path.dirname(HERE)), 'brand', 'fonts')
for name, file in (('Text', 'Atkinson-Regular'), ('Text-SB', 'Atkinson-SemiBold'), ('Text-B', 'Atkinson-Bold'), ('Head', 'Besley-SemiBold')):
    pdfmetrics.registerFont(TTFont(name, f'{FONTS}/{file}.ttf'))

YEW, INK, MUTE, LINE, GROUND = (HexColor(h) for h in ('#0B3A2C', '#10231C', '#44564F', '#8FA3A8', '#E2EBED'))
W, H = letter
M = 36                      # page margin
CW = W - 2 * M              # content width
LBL = 7.6                   # label size
FH = 13                     # text field height
GAP = 10                    # gap between fields in a row

# FORM_SPEC picks another form's field list, e.g. deed_transfer.json.
spec = json.load(open(os.environ.get('FORM_SPEC') or os.path.join(HERE, 'fields.json')))
out = sys.argv[1] if len(sys.argv) > 1 else 'grave-opening-request-form.pdf'
c = canvas.Canvas(out, pagesize=letter)
c.setTitle(spec['title'])
c.setAuthor('Yewkeep')
c.setSubject(spec.get('subject', 'A grave opening request form for cemeteries and funeral homes'))
c.setCreator('yewkeep.com')
form = c.acroForm
used = set()


def fid(name):
    base = ''.join(ch if ch.isalnum() else '_' for ch in name.lower()).strip('_')[:40] or 'field'
    n, i = base, 2
    while n in used:
        n, i = f'{base}_{i}', i + 1
    used.add(n)
    return n


def text_field(x, y, w, label, h=FH, multiline=False):
    """Label above, an underline, and a fillable field on it. y is the top of the label."""
    c.setFont('Text', LBL)
    c.setFillColor(MUTE)
    c.drawString(x, y - LBL, label)
    fy = y - LBL - 2 - h
    c.setStrokeColor(LINE)
    c.setLineWidth(0.7)
    if multiline:
        c.rect(x, fy, w, h, stroke=1, fill=0)
    else:
        c.line(x, fy, x + w, fy)
    form.textfield(name=fid(label), tooltip=label, x=x, y=fy + 0.5, width=w, height=h - 1, borderWidth=0,
                   fillColor=None, borderColor=None, textColor=INK, fontName='Helvetica', fontSize=0 if multiline else 9,
                   fieldFlags='multiline' if multiline else '', forceBorder=False)
    return fy


def row(y, items, h=FH):
    """items: [(label, share)] across the full width. Returns the bottom y."""
    total = sum(s for _, s in items)
    avail = CW - GAP * (len(items) - 1)
    x, bottom = M, y
    for label, share in items:
        w = avail * share / total
        bottom = min(bottom, text_field(x, y, w, label, h=h, multiline=h > FH))
        x += w + GAP
    return bottom


def checks(y, label, opts, x0=M, width=CW):
    """A label, then checkboxes that wrap. Returns the bottom y."""
    c.setFont('Text-SB', 8.4)
    c.setFillColor(INK)
    lx = x0
    if label:
        c.drawString(x0, y - 9, label)
        lx = x0 + c.stringWidth(label, 'Text-SB', 8.4) + 10
    x, line_y = lx, y
    for o in opts:
        tw = c.stringWidth(o, 'Text', 8.6) + 18
        if x + tw > x0 + width:
            x, line_y = lx, line_y - 13
        form.checkbox(name=fid(o), tooltip=o, x=x, y=line_y - 10.5, size=9, buttonStyle='check', borderColor=YEW,
                      fillColor=white, textColor=YEW, borderWidth=0.8, forceBorder=True)
        c.setFont('Text', 8.6)
        c.setFillColor(INK)
        c.drawString(x + 13, line_y - 9, o)
        x += tw + 6
    return line_y - 13


def section(y, n, title, note=None):
    c.setFillColor(YEW)
    c.rect(M, y - 14.5, 11.5, 14.5, stroke=0, fill=1)
    c.setFillColor(white)
    c.setFont('Text-B', 8)
    c.drawCentredString(M + 5.75, y - 10.2, str(n))
    c.setFillColor(YEW)
    c.setFont('Text-B', 11)
    c.drawString(M + 17, y - 11, title)
    if note:
        c.setFont('Text', 7.8)
        c.setFillColor(MUTE)
        c.drawRightString(W - M, y - 10.5, note)
    c.setStrokeColor(YEW)
    c.setLineWidth(0.8)
    c.line(M, y - 16, W - M, y - 16)
    return y - 20


def para(y, text, size=8.4, color=INK, font='Text', width=CW, x=M, lead=11):
    words, line = text.split(), ''
    c.setFont(font, size)
    c.setFillColor(color)
    for wd in words:
        t = (line + ' ' + wd).strip()
        if c.stringWidth(t, font, size) > width:
            c.drawString(x, y - size, line)
            y -= lead
            line = wd
        else:
            line = t
    if line:
        c.drawString(x, y - size, line)
        y -= lead
    return y


# Header
y = H - M
c.setFillColor(YEW)
c.setFont('Head', 22)
c.drawString(M, y - 24, spec['title'])
c.setFont('Text', 8.6)
c.setFillColor(MUTE)
para(y - 30, spec['subtitle'], size=8.6, color=MUTE, width=270, lead=10.5)
text_field(M + 300, y - 6, CW - 300, 'Cemetery')
text_field(M + 300, y - 30, (CW - 300 - GAP) / 2, 'Office phone')
text_field(M + 300 + (CW - 300 + GAP) / 2, y - 30, (CW - 300 - GAP) / 2, 'Office email')
y -= 58
c.setFillColor(GROUND)
c.rect(M, y - 26, CW, 26, stroke=0, fill=1)
para(y - 4, spec['intro'], size=8.4, color=INK, x=M + 10, width=CW - 20, lead=10.5)
y -= 34

for i, s in enumerate(spec['sections'], 1):
    office = s.get('office')
    if office:
        y -= 6
        top = y
        y -= 4
    y = section(y, i, s['title'], s.get('note'))
    for part in s['parts']:
        kind = part[0]
        if kind == 'row':
            y = row(y, part[1], h=part[2] if len(part) > 2 else FH) - 4
        elif kind == 'checks':
            y = checks(y, part[1], part[2]) - 1
        elif kind == 'text':
            y = para(y, part[1], size=7.9, color=MUTE, lead=10) - 4
    y -= 2
    if office:
        # Shade the office block behind what was drawn: redraw is simpler as a frame.
        c.setStrokeColor(YEW)
        c.setLineWidth(1.4)
        c.rect(M - 8, y + 2, CW + 16, top - y, stroke=1, fill=0)

# Footer
c.setFont('Text', 7.4)
c.setFillColor(MUTE)
c.drawString(M, M - 16, spec['footer_left'])
c.drawRightString(W - M, M - 16, spec['footer_right'])
c.save()

# Screen readers get a language, the form's own title and the fields in reading order.
from pypdf import PdfReader, PdfWriter
from pypdf.generic import BooleanObject, DictionaryObject, NameObject, TextStringObject

w = PdfWriter(clone_from=PdfReader(out))
w.root_object[NameObject('/Lang')] = TextStringObject('en-US')
w.root_object[NameObject('/ViewerPreferences')] = DictionaryObject({NameObject('/DisplayDocTitle'): BooleanObject(True)})
w.pages[0][NameObject('/Tabs')] = NameObject('/R')
w.write(out)
print(out, 'bottom of content at', round(y), 'pt (footer at', M - 16, ')')
