import JSZip from "jszip";
import type { Db } from "@/db/client";
import { listCompanies } from "../companies";
import type { Storage } from "../storage";
import { buildAnnualReport, type AnnualReport } from "./build";
import { receiptFileName, reportCsv } from "./csv";
import { reportPdf } from "./pdf";

export function companyFilePrefix(name: string): string {
  return name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "Company";
}

/** Add a company's PDF, CSV and receipts (in folders by category) under `folder`. */
async function addCompany(zip: JSZip, report: AnnualReport, storage: Storage, folder = "") {
  const prefix = `${folder}${companyFilePrefix(report.company.name)}`;
  zip.file(`${prefix}-Expenses-${report.year}.pdf`, await reportPdf(report));
  zip.file(`${prefix}-Expenses-${report.year}.csv`, reportCsv(report));
  const receipts = zip.folder(`${prefix}-Receipts-${report.year}`)!;
  const seen = new Set<string>();
  for (const e of report.expenses) {
    if (!e.receiptFileKey || seen.has(e.receiptFileKey)) continue;
    seen.add(e.receiptFileKey);
    const data = await storage.get(e.receiptFileKey);
    if (!data) continue;
    const cat = (e.categoryName ?? "Uncategorized").replace(/[\\/:*?"<>|]+/g, "-");
    receipts.file(`${cat}/${receiptFileName(e)}`, data);
  }
}

export async function companyBundle(
  db: Db,
  storage: Storage,
  userId: string,
  companyId: string,
  year: number,
): Promise<{ fileName: string; data: Uint8Array }> {
  const report = await buildAnnualReport(db, userId, companyId, year);
  const zip = new JSZip();
  await addCompany(zip, report, storage);
  return {
    fileName: `${companyFilePrefix(report.company.name)}-${year}-report.zip`,
    data: await zip.generateAsync({ type: "uint8array" }),
  };
}

export async function allCompaniesBundle(
  db: Db,
  storage: Storage,
  userId: string,
  year: number,
): Promise<{ fileName: string; data: Uint8Array }> {
  const zip = new JSZip();
  const summary = ["Company,Tax form,Total (USD),Deductible (USD),Expenses"];
  for (const c of await listCompanies(db, userId)) {
    const report = await buildAnnualReport(db, userId, c.id, year);
    await addCompany(zip, report, storage, `${companyFilePrefix(c.name)}/`);
    summary.push(
      [c.name, c.taxForm, (report.totalCents / 100).toFixed(2), (report.deductibleCents / 100).toFixed(2), report.expenseCount]
        .map((v) => (/[",]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v)))
        .join(","),
    );
  }
  zip.file(`All-Companies-Summary-${year}.csv`, summary.join("\r\n") + "\r\n");
  return { fileName: `All-Companies-${year}-reports.zip`, data: await zip.generateAsync({ type: "uint8array" }) };
}
