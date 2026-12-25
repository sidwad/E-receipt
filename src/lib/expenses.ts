import { and, asc, desc, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { categories, companies, expenses, receipts, type Expense } from "@/db/schema";
import { taxYearRange } from "./fiscal-year";
import { learnRule } from "./rules";

export const expenseInput = z.object({
  companyId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  merchant: z.string().trim().min(1, "Merchant is required").max(200),
  amountCents: z.number().int().positive("Amount must be more than zero"),
  taxCents: z.number().int().nonnegative().nullish(),
  categoryId: z.string().uuid().nullish(),
  note: z.string().max(2000).nullish(),
  isDeductible: z.boolean().default(true),
  receiptId: z.string().uuid().nullish(),
  confidence: z.number().min(0).max(1).nullish(),
});
export type ExpenseInput = z.input<typeof expenseInput>;

async function assertOwnsCompany(db: Db, userId: string, companyId: string) {
  const c = await db.query.companies.findFirst({
    where: and(eq(companies.id, companyId), eq(companies.userId, userId)),
  });
  if (!c) throw new Error("Company not found");
}

async function assertOwnsCategory(db: Db, userId: string, categoryId: string | null | undefined) {
  if (!categoryId) return;
  const c = await db.query.categories.findFirst({
    where: and(eq(categories.id, categoryId), eq(categories.userId, userId)),
  });
  if (!c) throw new Error("Category not found");
}

export async function createExpense(db: Db, userId: string, input: ExpenseInput): Promise<Expense> {
  const data = expenseInput.parse(input);
  await assertOwnsCompany(db, userId, data.companyId);
  await assertOwnsCategory(db, userId, data.categoryId);
  const [row] = await db
    .insert(expenses)
    .values({ ...data, userId })
    .returning();
  return row;
}

export async function getExpense(db: Db, userId: string, id: string) {
  return db.query.expenses.findFirst({ where: and(eq(expenses.id, id), eq(expenses.userId, userId)) });
}

/**
 * Edit an expense. When the company or category changes and `remember` is set,
 * the merchant is learned so the next receipt from it is filed the same way.
 */
export async function updateExpense(
  db: Db,
  userId: string,
  id: string,
  patch: Partial<ExpenseInput>,
  opts: { remember?: boolean } = {},
): Promise<Expense> {
  const current = await getExpense(db, userId, id);
  if (!current) throw new Error("Expense not found");
  const merged = expenseInput.parse({ ...current, ...patch });
  if (merged.companyId !== current.companyId) await assertOwnsCompany(db, userId, merged.companyId);
  if (merged.categoryId !== current.categoryId) await assertOwnsCategory(db, userId, merged.categoryId);
  const [row] = await db
    .update(expenses)
    .set(merged)
    .where(and(eq(expenses.id, id), eq(expenses.userId, userId)))
    .returning();
  if (opts.remember) {
    await learnRule(db, userId, row.merchant, { companyId: row.companyId, categoryId: row.categoryId });
  }
  return row;
}

export async function deleteExpense(db: Db, userId: string, id: string): Promise<void> {
  await db.delete(expenses).where(and(eq(expenses.id, id), eq(expenses.userId, userId)));
}

export interface ExpenseRow extends Expense {
  categoryName: string | null;
  taxKind: string | null;
  receiptFileKey: string | null;
  receiptFileName: string | null;
}

/** Expenses of one company in one tax year, oldest first. */
export async function listCompanyYear(
  db: Db,
  userId: string,
  companyId: string,
  year: number,
  order: "asc" | "desc" = "asc",
): Promise<ExpenseRow[]> {
  const company = await db.query.companies.findFirst({
    where: and(eq(companies.id, companyId), eq(companies.userId, userId)),
  });
  if (!company) throw new Error("Company not found");
  const { start, end } = taxYearRange(year, company.fiscalYearStartMonth);
  const rows = await db
    .select({
      expense: expenses,
      categoryName: categories.name,
      taxKind: categories.taxKind,
      receiptFileKey: receipts.fileKey,
      receiptFileName: receipts.fileName,
    })
    .from(expenses)
    .leftJoin(categories, eq(expenses.categoryId, categories.id))
    .leftJoin(receipts, eq(expenses.receiptId, receipts.id))
    .where(
      and(
        eq(expenses.userId, userId),
        eq(expenses.companyId, companyId),
        gte(expenses.date, start),
        lt(expenses.date, end),
      ),
    )
    .orderBy(order === "asc" ? asc(expenses.date) : desc(expenses.date), asc(expenses.createdAt));
  return rows.map((r) => ({
    ...r.expense,
    categoryName: r.categoryName,
    taxKind: r.taxKind,
    receiptFileKey: r.receiptFileKey,
    receiptFileName: r.receiptFileName,
  }));
}
