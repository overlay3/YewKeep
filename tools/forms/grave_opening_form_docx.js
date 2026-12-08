// Builds the editable Word version of the grave opening request form from fields.json.
// Run: node tools/forms/grave_opening_form_docx.js site/public/assets/resources/grave-opening-request-form.docx
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType,
  TableLayoutType, HeightRule, Footer, Tab, TabStopType,
} = require('docx');

// FORM_SPEC picks another form's field list, e.g. deed_transfer.json.
const spec = JSON.parse(fs.readFileSync(process.env.FORM_SPEC || path.join(__dirname, 'fields.json'), 'utf8'));
const out = process.argv[2] || 'grave-opening-request-form.docx';
const YEW = '0B3A2C', MUTE = '56635A', LINE = '9AA29B', GROUND = 'F4F1EA', FLAG = 'A43A30', INK = '14241D';
const FONT = 'Arial', SERIF = 'Georgia';
const CW = 10800, GAP = 200; // content width at 0.5in margins, gap between fields (DXA)
const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const noCell = { top: none, bottom: none, left: none, right: none };
const noTable = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };
const zero = { top: 0, bottom: 0, left: 0, right: 0 };
const run = (text, o = {}) => new TextRun({ text, font: FONT, size: 18, color: INK, ...o });
const tabs = (w) => [{ type: TabStopType.RIGHT, position: w }];

function fieldRow(items, h = 230, width = CW) {
  const total = items.reduce((a, b) => a + b[1], 0), avail = width - GAP * (items.length - 1), widths = [];
  items.forEach((it, i) => { widths.push(Math.floor((avail * it[1]) / total)); if (i < items.length - 1) widths.push(GAP); });
  widths[0] += width - widths.reduce((a, b) => a + b, 0);
  const tall = h > 230;
  const labels = [], inputs = [];
  widths.forEach((w, i) => {
    const gap = i % 2 === 1, it = items[Math.floor(i / 2)];
    labels.push(new TableCell({ width: { size: w, type: WidthType.DXA }, borders: noCell, margins: zero,
      children: [new Paragraph({ spacing: { before: 30, after: 0 }, children: gap ? [] : [run(it[0], { size: 15, color: MUTE })] })] }));
    const line = { style: BorderStyle.SINGLE, size: 6, color: LINE };
    inputs.push(new TableCell({ width: { size: w, type: WidthType.DXA }, margins: tall ? { top: 40, bottom: 40, left: 80, right: 80 } : zero,
      borders: gap ? noCell : tall ? { top: line, bottom: line, left: line, right: line } : { ...noCell, bottom: line },
      children: [new Paragraph({ children: [run('', { size: 20 })] })] }));
  });
  return new Table({ width: { size: width, type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED, borders: noTable,
    rows: [new TableRow({ children: labels }), new TableRow({ height: { value: h, rule: HeightRule.ATLEAST }, children: inputs })] });
}

function checks(label, opts) {
  const kids = [];
  if (label) kids.push(run(label + '   ', { bold: true, size: 17 }));
  opts.forEach((o, i) => { kids.push(run('☐ ', { size: 19, color: YEW, font: 'Segoe UI Symbol' }), run(o + (i < opts.length - 1 ? '      ' : ''), { size: 17 })); });
  return new Paragraph({ spacing: { before: 60, after: 0 }, children: kids });
}

function heading(n, title, note, width = CW) {
  const kids = [run(`${n}  `, { bold: true, color: FLAG, size: 21 }), run(title, { bold: true, color: YEW, size: 21 })];
  if (note) kids.push(new TextRun({ children: [new Tab()] }), run(note, { size: 14, color: MUTE }));
  return new Paragraph({ keepNext: true, tabStops: tabs(width), spacing: { before: 110, after: 10 }, border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: YEW, space: 2 } }, children: kids });
}

function sectionBody(s, n) {
  const kids = [heading(n, s.title, s.note, s.office ? CW - 240 : CW)];
  for (const part of s.parts) {
    if (part[0] === 'row') kids.push(fieldRow(part[1], part[2] ? part[2] * 20 : 230, s.office ? CW - 240 : CW));
    else if (part[0] === 'checks') kids.push(checks(part[1], part[2]));
    else if (part[0] === 'text') kids.push(new Paragraph({ spacing: { before: 40, after: 0 }, children: [run(part[1], { size: 16, color: MUTE })] }));
  }
  return kids;
}

const body = [
  new Paragraph({ spacing: { after: 0 }, children: [run('', { size: 4 })], border: { top: { style: BorderStyle.SINGLE, size: 24, color: FLAG, space: 0 } }, indent: { right: CW - 1000 } }),
  new Paragraph({ spacing: { before: 60, after: 0 }, children: [new TextRun({ text: spec.title, font: SERIF, bold: true, size: 44, color: YEW })] }),
  new Paragraph({ spacing: { after: 40 }, children: [run(spec.subtitle, { size: 17, color: MUTE })] }),
  fieldRow([['Cemetery', 2.2], ['Office phone', 1], ['Office email', 1.5]]),
  new Paragraph({ spacing: { before: 0, after: 0, line: 140, lineRule: 'exact' }, children: [run('', { size: 2 })] }),
  new Table({ width: { size: CW, type: WidthType.DXA }, columnWidths: [CW], layout: TableLayoutType.FIXED, borders: noTable,
    rows: [new TableRow({ children: [new TableCell({ width: { size: CW, type: WidthType.DXA }, borders: noCell, shading: { type: ShadingType.CLEAR, fill: GROUND, color: 'auto' },
      margins: { top: 80, bottom: 80, left: 140, right: 140 }, children: [new Paragraph({ children: [run(spec.intro, { size: 17 })] })] })] })] }),
];

spec.sections.forEach((s, i) => {
  if (!s.office) { body.push(...sectionBody(s, i + 1)); return; }
  const dash = { style: BorderStyle.DASHED, size: 6, color: YEW };
  body.push(new Paragraph({ spacing: { before: 0, after: 0, line: 160, lineRule: 'exact' }, children: [run('', { size: 2 })] }));
  body.push(new Table({ width: { size: CW, type: WidthType.DXA }, columnWidths: [CW], layout: TableLayoutType.FIXED, borders: noTable,
    rows: [new TableRow({ cantSplit: true, children: [new TableCell({ width: { size: CW, type: WidthType.DXA }, borders: { top: dash, bottom: dash, left: dash, right: dash },
      margins: { top: 0, bottom: 120, left: 120, right: 120 }, children: sectionBody(s, i + 1) })] })] }));
});

const doc = new Document({
  creator: 'Yewkeep', title: spec.title, description: spec.subject || 'A grave opening request form for cemeteries and funeral homes',
  styles: { default: { document: { run: { font: FONT, size: 18 } } } },
  sections: [{
    properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 640, bottom: 600, left: 720, right: 720, footer: 320 } } },
    footers: { default: new Footer({ children: [new Paragraph({ tabStops: tabs(CW), children: [run(spec.footer_left, { size: 14, color: MUTE }), new TextRun({ children: [new Tab()] }), run(spec.footer_right, { size: 14, color: MUTE })] })] }) },
    children: body,
  }],
});
Packer.toBuffer(doc).then((b) => { fs.writeFileSync(out, b); console.log('wrote', out); });
