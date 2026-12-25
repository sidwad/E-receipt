import { centsToDecimal } from "../money";
import type { AnnualReport } from "./build";

function cell(v: string | number | null | undefined): string {
  const s = v == null ? "" : String(v);
  // Quote when needed, and neutralize spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function receiptFileName(e: { date: string; merchant: string; amountCents: number; receiptFileName: string | null }): string {
  const ext = (e.receiptFileName?.match(/\.[a-z0-9]{1,5}$/i)?.[0] ?? "").toLowerCase();
  const merchant = e.merchant.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "receipt";
  return `${e.date}_${merchant}_${centsToDecimal(e.amountCents)}${ext}`;
}

export function reportCsv(report: AnnualReport): string {
  const header = [
    "Company",
    "Date",
    "Merchant",
    "Category",
    "Tax line",
    "Amount (USD)",
    "Sales tax (USD)",
    "Deductible (USD)",
    "Note",
    "Receipt file",
  ];
  const lines = [header.map(cell).join(",")];
  for (const e of report.expenses) {
    lines.push(
      [
        report.company.name,
        e.date,
        e.merchant,
        e.categoryName ?? "Uncategorized",
        e.taxLine,
        centsToDecimal(e.amountCents),
        e.taxCents == null ? "" : centsToDecimal(e.taxCents),
        centsToDecimal(e.deductibleCents),
        e.note ?? "",
        e.receiptFileKey ? receiptFileName(e) : "",
      ]
        .map(cell)
        .join(","),
    );
  }
  return lines.join("\r\n") + "\r\n";
}
