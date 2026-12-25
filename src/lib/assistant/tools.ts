import { and, desc, eq, gte, ilike, lte } from "drizzle-orm";
import type { Db } from "@/db/client";
import { categories, chatMessages, companies, expenses } from "@/db/schema";
import { listCategories } from "../categories";
import { listCompanies } from "../companies";
import { createExpense, deleteExpense, getExpense, updateExpense } from "../expenses";
import { formatCents } from "../money";
import { reviewQueue } from "../pipeline";
import { buildAnnualReport } from "../report/build";

/**
 * Plain functions behind the assistant's tools, scoped to one user. They return
 * short text for the model. Changes to existing expenses are two-step: a proposal
 * is stored, and only a later user turn can confirm it.
 */
export class AssistantActions {
  constructor(
    private db: Db,
    private userId: string,
    /** id of the user's message that started this turn */
    private turnStartedAt: Date,
    private baseUrl: string,
  ) {}

  private async companyByName(name?: string | null) {
    if (!name) return null;
    const all = await listCompanies(this.db, this.userId);
    const n = name.toLowerCase().replace(/^#/, "");
    const hit = all.find((c) => c.shortCode === n || c.name.toLowerCase() === n || c.name.toLowerCase().startsWith(n));
    if (!hit) throw new Error(`No company matches "${name}". Companies: ${all.map((c) => c.name).join(", ")}`);
    return hit;
  }

  private async categoryByName(name?: string | null, companyId?: string) {
    if (!name) return null;
    const all = await listCategories(this.db, this.userId, companyId);
    const n = name.toLowerCase();
    const hit = all.find((c) => c.name.toLowerCase() === n) ?? all.find((c) => c.name.toLowerCase().includes(n));
    if (!hit) throw new Error(`No category matches "${name}". Categories: ${all.map((c) => c.name).join(", ")}`);
    return hit;
  }

  async listCompanies(): Promise<string> {
    const all = await listCompanies(this.db, this.userId);
    if (!all.length) return "No companies yet.";
    return all.map((c) => `${c.name} (#${c.shortCode}, ${c.taxForm})`).join("\n");
  }

  async searchExpenses(q: {
    company?: string | null;
    text?: string | null;
    category?: string | null;
    from?: string | null;
    to?: string | null;
    limit?: number | null;
  }): Promise<string> {
    const company = await this.companyByName(q.company);
    const conds = [eq(expenses.userId, this.userId)];
    if (company) conds.push(eq(expenses.companyId, company.id));
    if (q.text) conds.push(ilike(expenses.merchant, `%${q.text.replace(/[%_]/g, "")}%`));
    if (q.from) conds.push(gte(expenses.date, q.from));
    if (q.to) conds.push(lte(expenses.date, q.to));
    if (q.category) {
      const cat = await this.categoryByName(q.category, company?.id);
      if (cat) conds.push(eq(expenses.categoryId, cat.id));
    }
    const rows = await this.db
      .select({ e: expenses, company: companies.name, category: categories.name })
      .from(expenses)
      .innerJoin(companies, eq(expenses.companyId, companies.id))
      .leftJoin(categories, eq(expenses.categoryId, categories.id))
      .where(and(...conds))
      .orderBy(desc(expenses.date))
      .limit(Math.min(q.limit ?? 20, 50));
    if (!rows.length) return "No matching expenses.";
    return rows
      .map(
        (r) =>
          `id=${r.e.id} | ${r.e.date} | ${r.e.merchant} | ${formatCents(r.e.amountCents)} | ${r.category ?? "Uncategorized"} | ${r.company}${r.e.receiptId ? "" : " | no receipt"}`,
      )
      .join("\n");
  }

  async summarize(q: { company?: string | null; year: number; by: "category" | "tax_line" | "month" | "merchant" }): Promise<string> {
    const targets = q.company ? [await this.companyByName(q.company)] : await listCompanies(this.db, this.userId);
    const out: string[] = [];
    for (const c of targets) {
      if (!c) continue;
      const r = await buildAnnualReport(this.db, this.userId, c.id, q.year);
      out.push(`${c.name} ${q.year}: spent ${formatCents(r.totalCents)}, deductible ${formatCents(r.deductibleCents)}, ${r.expenseCount} expenses, ${r.missingReceipts.length} missing receipts.`);
      if (q.by === "category") r.byCategoryMonth.forEach((x) => out.push(`  ${x.category}: ${formatCents(x.totalCents)}`));
      if (q.by === "tax_line") r.byTaxLine.forEach((x) => out.push(`  ${x.line}: ${formatCents(x.deductibleCents)} deductible`));
      if (q.by === "merchant") r.topMerchants.forEach((x) => out.push(`  ${x.merchant}: ${formatCents(x.amountCents)} (${x.count})`));
      if (q.by === "month") {
        const months = Array.from({ length: 12 }, (_, i) => r.byCategoryMonth.reduce((a, cat) => a + cat.months[i], 0));
        months.forEach((m, i) => m && out.push(`  month ${i + 1}: ${formatCents(m)}`));
      }
    }
    return out.join("\n") || "No companies.";
  }

  async reviewItems(): Promise<string> {
    const items = await reviewQueue(this.db, this.userId);
    if (!items.length) return "The review queue is empty.";
    return items
      .slice(0, 15)
      .map((i) => {
        const what = i.expense
          ? `${i.expense.merchant} ${formatCents(i.expense.amountCents)} on ${i.expense.date}`
          : i.extracted?.merchant ?? "unreadable receipt";
        return `receipt=${i.receipt.id} | ${what} | ${i.receipt.reviewReason ?? ""}${i.expense ? ` | expense=${i.expense.id}` : ""}`;
      })
      .join("\n");
  }

  /** Adding a new expense is direct (and can be undone); the user asked for it explicitly. */
  async addExpense(q: { company: string; date: string; merchant: string; amount_cents: number; category?: string | null; note?: string | null }) {
    const company = await this.companyByName(q.company);
    if (!company) throw new Error("Company is required");
    const cat = await this.categoryByName(q.category, company.id);
    const e = await createExpense(this.db, this.userId, {
      companyId: company.id,
      date: q.date,
      merchant: q.merchant,
      amountCents: q.amount_cents,
      categoryId: cat?.id ?? null,
      note: q.note ?? null,
    });
    await this.log({ kind: "create", expenseId: e.id, applied: true }, `Added ${e.merchant} ${formatCents(e.amountCents)}`);
    return `Added id=${e.id}: ${e.merchant} ${formatCents(e.amountCents)} on ${e.date}, ${cat?.name ?? "Uncategorized"}, ${company.name}. No receipt is attached.`;
  }

  async proposeChange(q: {
    expense_id: string;
    delete?: boolean | null;
    company?: string | null;
    category?: string | null;
    date?: string | null;
    merchant?: string | null;
    amount_cents?: number | null;
    note?: string | null;
  }): Promise<string> {
    const e = await getExpense(this.db, this.userId, q.expense_id);
    if (!e) throw new Error("Expense not found; search for it first.");
    const company = await this.companyByName(q.company);
    const cat = await this.categoryByName(q.category, company?.id ?? e.companyId);
    const patch: Record<string, unknown> = {};
    if (company) patch.companyId = company.id;
    if (cat) patch.categoryId = cat.id;
    if (q.date) patch.date = q.date;
    if (q.merchant) patch.merchant = q.merchant;
    if (q.amount_cents) patch.amountCents = q.amount_cents;
    if (q.note != null) patch.note = q.note;
    const description = q.delete
      ? `Delete ${e.merchant} ${formatCents(e.amountCents)} on ${e.date}`
      : `Change ${e.merchant} ${formatCents(e.amountCents)} on ${e.date}: ${[
          company && `company to ${company.name}`,
          cat && `category to ${cat.name}`,
          q.date && `date to ${q.date}`,
          q.merchant && `merchant to ${q.merchant}`,
          q.amount_cents && `amount to ${formatCents(q.amount_cents)}`,
          q.note != null && `note to "${q.note}"`,
        ]
          .filter(Boolean)
          .join(", ")}`;
    if (!q.delete && Object.keys(patch).length === 0) throw new Error("Nothing to change.");
    const [row] = await this.db
      .insert(chatMessages)
      .values({
        userId: this.userId,
        channel: "tool",
        role: "proposal",
        content: description,
        actionsTaken: { kind: q.delete ? "delete" : "update", expenseId: e.id, patch, before: e, applied: false },
      })
      .returning();
    return `Proposal change_id=${row.id}: ${description}. Ask the user to confirm. It can only be applied after they reply yes.`;
  }

  async confirmChange(changeId: string): Promise<string> {
    const p = await this.db.query.chatMessages.findFirst({
      where: and(eq(chatMessages.id, changeId), eq(chatMessages.userId, this.userId), eq(chatMessages.role, "proposal")),
    });
    if (!p) throw new Error("No such proposal.");
    const a = p.actionsTaken as { kind: string; expenseId: string; patch: Record<string, unknown>; applied: boolean };
    if (a.applied) return "Already applied.";
    if (p.createdAt >= this.turnStartedAt) {
      throw new Error("This change was proposed in this same turn. Ask the user to confirm first and wait for their reply.");
    }
    if (a.kind === "delete") await deleteExpense(this.db, this.userId, a.expenseId);
    else await updateExpense(this.db, this.userId, a.expenseId, a.patch, { remember: Boolean(a.patch.companyId || a.patch.categoryId) });
    await this.db.update(chatMessages).set({ actionsTaken: { ...a, applied: true } }).where(eq(chatMessages.id, p.id));
    await this.log({ ...a, proposalId: p.id, applied: true }, `Applied: ${p.content}`);
    return `Done: ${p.content}`;
  }

  /** Undo the most recent change the assistant applied. */
  async undoLast(): Promise<string> {
    const last = await this.db.query.chatMessages.findFirst({
      where: and(eq(chatMessages.userId, this.userId), eq(chatMessages.role, "action")),
      orderBy: desc(chatMessages.createdAt),
    });
    if (!last) return "Nothing to undo.";
    const a = last.actionsTaken as {
      kind: string;
      expenseId: string;
      before?: Record<string, unknown> & { date: string; merchant: string; amountCents: number; companyId: string };
      undone?: boolean;
    };
    if (a.undone) return "The last change was already undone.";
    if (a.kind === "create") await deleteExpense(this.db, this.userId, a.expenseId);
    else if (a.kind === "update" && a.before) {
      const b = a.before;
      await updateExpense(this.db, this.userId, a.expenseId, {
        companyId: b.companyId,
        date: b.date,
        merchant: b.merchant,
        amountCents: b.amountCents,
        categoryId: (b.categoryId as string | null) ?? null,
        note: (b.note as string | null) ?? null,
      });
    } else if (a.kind === "delete" && a.before) {
      const b = a.before;
      await createExpense(this.db, this.userId, {
        companyId: b.companyId,
        date: b.date,
        merchant: b.merchant,
        amountCents: b.amountCents,
        categoryId: (b.categoryId as string | null) ?? null,
        note: (b.note as string | null) ?? null,
        receiptId: (b.receiptId as string | null) ?? null,
      });
    }
    await this.db.update(chatMessages).set({ actionsTaken: { ...a, undone: true } }).where(eq(chatMessages.id, last.id));
    return `Undid: ${last.content}`;
  }

  async reportLink(q: { company?: string | null; year: number; format: "zip" | "pdf" | "csv" }): Promise<string> {
    const company = await this.companyByName(q.company);
    const id = company ? company.id : "all";
    const format = company ? q.format : "zip";
    return `${this.baseUrl}/api/reports?company=${id}&year=${q.year}&format=${format} (opens after signing in)`;
  }

  private async log(actions: Record<string, unknown>, content: string) {
    await this.db.insert(chatMessages).values({ userId: this.userId, channel: "tool", role: "action", content, actionsTaken: actions });
  }
}

/** Recent conversation as plain text turns (oldest first). */
export async function recentHistory(db: Db, userId: string, limit = 12) {
  const rows = await db.query.chatMessages.findMany({
    where: and(eq(chatMessages.userId, userId)),
    orderBy: desc(chatMessages.createdAt),
    limit: limit * 3,
  });
  return rows
    .filter((r) => r.role === "user" || r.role === "assistant")
    .slice(0, limit)
    .reverse();
}

