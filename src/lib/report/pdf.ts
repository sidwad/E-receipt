import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatCents } from "../money";
import { ENTITY_TYPE_LABELS, TAX_FORM_LABELS } from "../tax-forms";
import type { AnnualReport } from "./build";

const PAGE_W = 612; // US Letter, points
const PAGE_H = 792;
const MARGIN = 48;
const INK = rgb(0.1, 0.1, 0.12);
const QUIET = rgb(0.42, 0.42, 0.45);
const RULE = rgb(0.85, 0.85, 0.87);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Standard PDF fonts only cover WinAnsi; replace anything else. */
function clean(s: string): string {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7E]/g, "?");
}

class Writer {
  page!: PDFPage;
  y = 0;
  constructor(
    private doc: PDFDocument,
    public font: PDFFont,
    public bold: PDFFont,
    private footer: string,
  ) {
    this.newPage();
  }

  newPage() {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.y = PAGE_H - MARGIN;
    const n = this.doc.getPageCount();
    this.page.drawText(clean(`${this.footer}  |  page ${n}`), {
      x: MARGIN,
      y: 24,
      size: 8,
      font: this.font,
      color: QUIET,
    });
  }

  ensure(h: number) {
    if (this.y - h < MARGIN) this.newPage();
  }

  text(s: string, opts: { size?: number; bold?: boolean; color?: typeof INK; x?: number; gap?: number } = {}) {
    const size = opts.size ?? 10;
    this.ensure(size + 4);
    this.page.drawText(clean(s), {
      x: opts.x ?? MARGIN,
      y: this.y - size,
      size,
      font: opts.bold ? this.bold : this.font,
      color: opts.color ?? INK,
    });
    this.y -= size + (opts.gap ?? 6);
  }

  space(h: number) {
    this.y -= h;
  }

  rule() {
    this.ensure(8);
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: PAGE_W - MARGIN, y: this.y },
      thickness: 0.5,
      color: RULE,
    });
    this.y -= 8;
  }

  /** A row of cells at fixed x positions; `right` marks right-aligned columns. */
  row(cells: string[], xs: number[], opts: { size?: number; bold?: boolean; right?: boolean[]; widths?: number[] } = {}) {
    const size = opts.size ?? 9;
    this.ensure(size + 6);
    const font = opts.bold ? this.bold : this.font;
    cells.forEach((c, i) => {
      let s = clean(c);
      const maxW = opts.widths?.[i];
      if (maxW) while (s.length > 1 && font.widthOfTextAtSize(s, size) > maxW) s = s.slice(0, -2) + "~";
      const w = font.widthOfTextAtSize(s, size);
      const x = opts.right?.[i] ? xs[i] - w : xs[i];
      this.page.drawText(s, { x, y: this.y - size, size, font, color: INK });
    });
    this.y -= size + 5;
  }
}

export async function reportPdf(report: AnnualReport): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${report.company.name} expenses ${report.year}`);
  doc.setCreator("Expense Tracker");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const c = report.company;
  const w = new Writer(doc, font, bold, `${c.name} - ${report.year} expense report`);
  const right = PAGE_W - MARGIN;

  // Cover
  w.text(c.name, { size: 22, bold: true, gap: 8 });
  w.text(`Annual expense report, tax year ${report.year}`, { size: 13, gap: 4 });
  w.text(
    `${ENTITY_TYPE_LABELS[c.entityType]}  |  ${TAX_FORM_LABELS[c.taxForm]}${c.taxId ? `  |  EIN ${c.taxId}` : ""}`,
    { size: 10, color: QUIET },
  );
  w.text(`Generated ${report.generatedAt.slice(0, 10)}`, { size: 10, color: QUIET, gap: 18 });

  w.row(["Total spent", "Deductible", "Expenses", "Receipts"], [MARGIN, 200, 340, 440], { size: 9 });
  w.row(
    [formatCents(report.totalCents), formatCents(report.deductibleCents), String(report.expenseCount), String(report.receiptCount)],
    [MARGIN, 200, 340, 440],
    { size: 16, bold: true },
  );
  w.space(18);

  // Tax summary
  w.text(`Tax summary: ${TAX_FORM_LABELS[c.taxForm]}`, { size: 14, bold: true, gap: 8 });
  w.row(["Line", "Items", "Spent", "Deductible"], [MARGIN, 360, 460, right], {
    bold: true,
    right: [false, true, true, true],
  });
  w.rule();
  for (const t of report.byTaxLine) {
    w.row([t.line, String(t.count), formatCents(t.amountCents), formatCents(t.deductibleCents)], [MARGIN, 360, 460, right], {
      right: [false, true, true, true],
      widths: [290],
    });
  }
  w.rule();
  w.row(["Total", "", formatCents(report.totalCents), formatCents(report.deductibleCents)], [MARGIN, 360, 460, right], {
    bold: true,
    right: [false, true, true, true],
  });
  if (report.meals.amountCents > 0) {
    w.space(4);
    w.text(
      `Meals: ${formatCents(report.meals.amountCents)} spent, ${formatCents(report.meals.deductibleCents)} counted at the usual 50% limit.`,
      { size: 9, color: QUIET },
    );
  }
  w.text("Prepared from your records for your tax preparer. This is not tax advice.", { size: 9, color: QUIET, gap: 14 });

  // Missing receipts
  w.text("Missing receipts", { size: 14, bold: true, gap: 8 });
  if (report.missingReceipts.length === 0) {
    w.text("None. Every expense of $75 or more and every travel expense has a receipt.", { size: 10, gap: 14 });
  } else {
    const n = report.missingReceipts.length;
    w.text(`${n} ${n === 1 ? "expense" : "expenses"} of $75 or more, or for travel, ${n === 1 ? "has" : "have"} no receipt attached:`, { size: 10 });
    for (const e of report.missingReceipts) {
      w.row([e.date, e.merchant, e.categoryName ?? "Uncategorized", formatCents(e.amountCents)], [MARGIN, 120, 330, right], {
        right: [false, false, false, true],
        widths: [70, 200, 150],
      });
    }
    w.space(10);
  }

  // Category by month
  w.newPage();
  w.text("Spending by category and month", { size: 14, bold: true, gap: 8 });
  const catW = 150;
  const colW = (right - MARGIN - catW - 52) / 12;
  const xs = [MARGIN, ...Array.from({ length: 12 }, (_, i) => MARGIN + catW + colW * (i + 1)), right];
  const monthLabels = Array.from({ length: 12 }, (_, i) => MONTHS[(c.fiscalYearStartMonth - 1 + i) % 12]);
  const rightCols = [false, ...Array(13).fill(true)];
  w.row(["Category", ...monthLabels, "Total"], xs, { size: 7.5, bold: true, right: rightCols });
  w.rule();
  const k = (cents: number) => (cents === 0 ? "" : String(Math.round(cents / 100)));
  for (const r of report.byCategoryMonth) {
    w.row([r.category, ...r.months.map(k), formatCents(r.totalCents)], xs, {
      size: 7.5,
      right: rightCols,
      widths: [catW - 4],
    });
  }
  w.text("Monthly amounts in whole dollars.", { size: 8, color: QUIET, gap: 16 });

  // Top merchants
  w.text("Top merchants", { size: 14, bold: true, gap: 8 });
  for (const m of report.topMerchants) {
    w.row([m.merchant, `${m.count} ${m.count === 1 ? "expense" : "expenses"}`, formatCents(m.amountCents)], [MARGIN, 360, right], {
      right: [false, true, true],
      widths: [280],
    });
  }

  // Detail by category
  w.newPage();
  w.text("All expenses by category", { size: 14, bold: true, gap: 10 });
  const groups = new Map<string, typeof report.expenses>();
  for (const e of report.expenses) {
    const key = e.categoryName ?? "Uncategorized";
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const cols = [MARGIN, 112, 300, 450, right];
  for (const [cat, items] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    w.ensure(40);
    w.text(cat, { size: 11, bold: true, gap: 4 });
    for (const e of items) {
      w.row(
        [e.date, e.merchant, e.note ?? "", e.receiptFileKey ? "receipt" : "no receipt", formatCents(e.amountCents)],
        cols,
        { right: [false, false, false, false, true], widths: [60, 180, 140, 70] },
      );
    }
    w.row(["", "", "", "Subtotal", formatCents(items.reduce((a, e) => a + e.amountCents, 0))], cols, {
      bold: true,
      right: [false, false, false, false, true],
    });
    w.space(8);
  }
  if (report.expenses.length === 0) w.text("No expenses recorded for this year.");

  return doc.save();
}
