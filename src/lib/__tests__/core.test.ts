import { beforeEach, describe, expect, it } from "vitest";
import { createLocalDb, type Db } from "@/db/client";
import { createCompany, findCompanyByAlias, listCompanies } from "../companies";
import { listCategories } from "../categories";
import { createExpense, listCompanyYear, updateExpense } from "../expenses";
import { normalizeMerchant } from "../merchant";
import { formatCents, parseDollars } from "../money";
import { findRule } from "../rules";
import { ensureUser } from "../users";
import { buildAnnualReport } from "../report/build";
import { reportCsv } from "../report/csv";
import { reportPdf } from "../report/pdf";

let db: Db;
let userId: string;

beforeEach(async () => {
  db = await createLocalDb();
  userId = (await ensureUser(db, { name: "Owner", email: "owner@example.com" })).id;
});

async function cat(name: string) {
  const c = (await listCategories(db, userId)).find((x) => x.name === name);
  if (!c) throw new Error(`no category ${name}`);
  return c.id;
}

describe("money", () => {
  it("parses and formats dollars", () => {
    expect(parseDollars("$1,234.5")).toBe(123450);
    expect(parseDollars("42")).toBe(4200);
    expect(parseDollars("4.2.1")).toBeNull();
    expect(formatCents(123450)).toBe("$1,234.50");
  });
});

describe("merchant normalization", () => {
  it("matches store variants", () => {
    expect(normalizeMerchant("SHELL OIL 57442")).toBe(normalizeMerchant("Shell #12"));
  });
});

describe("companies", () => {
  it("creates companies with a tax form from the entity type and a private alias", async () => {
    const a = await createCompany(db, userId, { name: "Acme Consulting", shortCode: "acme", entityType: "single_member_llc" });
    const b = await createCompany(db, userId, { name: "Birchwood", entityType: "s_corp" });
    expect(a.taxForm).toBe("schedule_c");
    expect(b.taxForm).toBe("form_1120s");
    expect(a.inboundAlias).toMatch(/^acme\.[0-9a-f]{6}$/);
    expect((await findCompanyByAlias(db, a.inboundAlias))?.id).toBe(a.id);
    expect((await listCompanies(db, userId)).map((c) => c.name)).toEqual(["Acme Consulting", "Birchwood"]);
    await expect(createCompany(db, userId, { name: "Acme 2", shortCode: "acme", entityType: "s_corp" })).rejects.toThrow(
      /already used/,
    );
  });
});

describe("expenses and reports", () => {
  it("keeps companies separate and builds a tax summary", async () => {
    const acme = await createCompany(db, userId, { name: "Acme", entityType: "sole_prop" });
    const birch = await createCompany(db, userId, { name: "Birchwood", entityType: "s_corp" });
    await createExpense(db, userId, { companyId: acme.id, date: "2026-03-14", merchant: "Shell", amountCents: 5210, categoryId: await cat("Auto: Fuel") });
    await createExpense(db, userId, { companyId: acme.id, date: "2026-03-20", merchant: "Joe's Diner", amountCents: 4000, categoryId: await cat("Meals (business)") });
    await createExpense(db, userId, { companyId: acme.id, date: "2026-07-02", merchant: "Delta", amountCents: 41000, categoryId: await cat("Travel: Airfare and lodging") });
    await createExpense(db, userId, { companyId: acme.id, date: "2025-12-31", merchant: "Last year", amountCents: 999 });
    await createExpense(db, userId, { companyId: birch.id, date: "2026-05-01", merchant: "Adobe", amountCents: 5999, categoryId: await cat("Software and subscriptions") });

    const r = await buildAnnualReport(db, userId, acme.id, 2026);
    expect(r.expenseCount).toBe(3);
    expect(r.totalCents).toBe(5210 + 4000 + 41000);
    expect(r.deductibleCents).toBe(5210 + 2000 + 41000);
    expect(r.meals).toEqual({ amountCents: 4000, deductibleCents: 2000 });
    expect(r.byTaxLine.map((t) => t.line)).toContain("Line 9 Car and truck expenses");
    expect(r.byTaxLine.map((t) => t.line)).toContain("Line 24b Deductible meals");
    expect(r.missingReceipts.map((e) => e.merchant)).toEqual(["Delta"]);
    expect(r.byCategoryMonth.find((c) => c.category === "Auto: Fuel")?.months[2]).toBe(5210);

    const b = await buildAnnualReport(db, userId, birch.id, 2026);
    expect(b.expenseCount).toBe(1);
    expect(b.byTaxLine[0].line).toBe("Other deductions: Office expense");

    const csv = reportCsv(r);
    expect(csv.split("\r\n")[0]).toContain("Tax line");
    expect(csv).toContain("Joe's Diner");
    const pdf = await reportPdf(r);
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe("%PDF-");
  });

  it("learns merchant rules from corrections", async () => {
    const acme = await createCompany(db, userId, { name: "Acme", entityType: "sole_prop" });
    const birch = await createCompany(db, userId, { name: "Birchwood", entityType: "s_corp" });
    const e = await createExpense(db, userId, { companyId: acme.id, date: "2026-02-01", merchant: "ADOBE INC 8812", amountCents: 5999 });
    await updateExpense(db, userId, e.id, { companyId: birch.id, categoryId: await cat("Software and subscriptions") }, { remember: true });
    const rule = await findRule(db, userId, "Adobe");
    expect(rule?.companyId).toBe(birch.id);
    expect(await listCompanyYear(db, userId, acme.id, 2026)).toHaveLength(0);
  });

  it("refuses another user's company", async () => {
    const other = await ensureUser(db, { name: "Other", email: "other@example.com" });
    const theirs = await createCompany(db, other.id, { name: "Theirs", entityType: "c_corp" });
    await expect(
      createExpense(db, userId, { companyId: theirs.id, date: "2026-01-01", merchant: "X", amountCents: 100 }),
    ).rejects.toThrow(/not found/);
  });

  it("neutralizes spreadsheet formulas in CSV", async () => {
    const acme = await createCompany(db, userId, { name: "Acme", entityType: "sole_prop" });
    await createExpense(db, userId, { companyId: acme.id, date: "2026-01-05", merchant: "=HYPERLINK(1)", amountCents: 100 });
    const csv = reportCsv(await buildAnnualReport(db, userId, acme.id, 2026));
    expect(csv).toContain("'=HYPERLINK(1)");
  });
});
