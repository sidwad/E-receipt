import type { Db } from "@/db/client";
import type { Company } from "@/db/schema";
import { getCompany } from "../companies";
import { listCompanyYear, type ExpenseRow } from "../expenses";
import { normalizeMerchant } from "../merchant";
import { RECEIPT_REQUIRED_CENTS, deductibleShare, taxLineFor } from "../tax-forms";

export interface TaxLineTotal {
  line: string;
  amountCents: number;
  deductibleCents: number;
  count: number;
}

export interface AnnualReport {
  company: Company;
  year: number;
  generatedAt: string;
  totalCents: number;
  deductibleCents: number;
  expenseCount: number;
  receiptCount: number;
  byTaxLine: TaxLineTotal[];
  /** category name -> 12 monthly totals (index 0 = first month of the tax year). */
  byCategoryMonth: { category: string; months: number[]; totalCents: number }[];
  topMerchants: { merchant: string; amountCents: number; count: number }[];
  /** Expenses of $75+ (or any lodging/travel) without a receipt attached. */
  missingReceipts: ExpenseRow[];
  meals: { amountCents: number; deductibleCents: number };
  expenses: (ExpenseRow & { taxLine: string; deductibleCents: number })[];
}

export async function buildAnnualReport(
  db: Db,
  userId: string,
  companyId: string,
  year: number,
): Promise<AnnualReport> {
  const company = await getCompany(db, userId, companyId);
  if (!company) throw new Error("Company not found");
  const rows = await listCompanyYear(db, userId, companyId, year);

  const enriched = rows.map((e) => {
    const kind = e.taxKind ?? "other";
    const share = e.isDeductible ? deductibleShare(kind) : 0;
    return {
      ...e,
      taxLine: e.isDeductible ? taxLineFor(company.taxForm, kind) : "Not deductible",
      deductibleCents: Math.round(e.amountCents * share),
    };
  });

  const lines = new Map<string, TaxLineTotal>();
  for (const e of enriched) {
    const t = lines.get(e.taxLine) ?? { line: e.taxLine, amountCents: 0, deductibleCents: 0, count: 0 };
    t.amountCents += e.amountCents;
    t.deductibleCents += e.deductibleCents;
    t.count += 1;
    lines.set(e.taxLine, t);
  }

  const startMonth = company.fiscalYearStartMonth;
  const cats = new Map<string, number[]>();
  for (const e of enriched) {
    const name = e.categoryName ?? "Uncategorized";
    const months = cats.get(name) ?? Array(12).fill(0);
    const m = Number(e.date.slice(5, 7));
    months[(m - startMonth + 12) % 12] += e.amountCents;
    cats.set(name, months);
  }

  const merchants = new Map<string, { merchant: string; amountCents: number; count: number }>();
  for (const e of enriched) {
    const key = normalizeMerchant(e.merchant) || e.merchant;
    const m = merchants.get(key) ?? { merchant: e.merchant, amountCents: 0, count: 0 };
    m.amountCents += e.amountCents;
    m.count += 1;
    merchants.set(key, m);
  }

  const meals = enriched.filter((e) => e.taxKind === "meals");

  return {
    company,
    year,
    generatedAt: new Date().toISOString(),
    totalCents: sum(enriched.map((e) => e.amountCents)),
    deductibleCents: sum(enriched.map((e) => e.deductibleCents)),
    expenseCount: enriched.length,
    receiptCount: new Set(enriched.filter((e) => e.receiptFileKey).map((e) => e.receiptFileKey)).size,
    byTaxLine: [...lines.values()].sort((a, b) => b.deductibleCents - a.deductibleCents),
    byCategoryMonth: [...cats.entries()]
      .map(([category, months]) => ({ category, months, totalCents: sum(months) }))
      .sort((a, b) => b.totalCents - a.totalCents),
    topMerchants: [...merchants.values()].sort((a, b) => b.amountCents - a.amountCents).slice(0, 10),
    missingReceipts: enriched.filter(
      (e) =>
        !e.receiptFileKey &&
        e.isDeductible &&
        (e.amountCents >= RECEIPT_REQUIRED_CENTS || e.taxKind === "travel"),
    ),
    meals: {
      amountCents: sum(meals.map((e) => e.amountCents)),
      deductibleCents: sum(meals.map((e) => e.deductibleCents)),
    },
    expenses: enriched,
  };
}

function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}
