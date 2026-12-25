import { and, eq, gte, inArray, lte } from "drizzle-orm";
import type { Db } from "@/db/client";
import { categories, companies, expenses, receipts, users, type Company, type Expense, type Receipt } from "@/db/schema";
import { listCategories } from "./categories";
import { findCompanyByCode, listCompanies } from "./companies";
import { emptyResult, toReceiptInput, type ExtractedReceipt, type ReceiptExtractor, type ReceiptInput } from "./extract";
import { normalizeMerchant } from "./merchant";
import { formatCents } from "./money";
import { findRule } from "./rules";
import type { Storage } from "./storage";

/** Below this, a field read by the extractor is worth a human look. */
export const REVIEW_CONFIDENCE = 0.7;

export interface IngestRequest {
  userId: string;
  source: Receipt["source"];
  file?: { data: Buffer; mimeType: string; fileName: string };
  text?: string;
  /** Company the receipt is known to belong to (forwarding alias, app picker). */
  companyId?: string | null;
  /** A short code the user typed, e.g. from "#acme". */
  companyCode?: string | null;
  today?: string;
}

export interface IngestResult {
  receipt: Receipt;
  expense: Expense | null;
  status: Receipt["status"];
  /** One line for an SMS/email reply or a toast. */
  message: string;
}

export interface PipelineDeps {
  db: Db;
  storage: Storage;
  extractor: ReceiptExtractor;
}

/** Pull "#acme" style company tags out of a message. Returns the first tag and the rest of the text. */
export function parseCompanyTag(text: string): { code: string | null; rest: string } {
  const m = text.match(/(^|\s)#([A-Za-z0-9]{1,16})\b/);
  if (!m) return { code: null, rest: text.trim() };
  return { code: m[2].toLowerCase(), rest: text.replace(m[0], " ").replace(/\s+/g, " ").trim() };
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function findDuplicate(db: Db, companyId: string, merchant: string, amountCents: number, date: string) {
  const candidates = await db.query.expenses.findMany({
    where: and(
      eq(expenses.companyId, companyId),
      eq(expenses.amountCents, amountCents),
      gte(expenses.date, addDays(date, -3)),
      lte(expenses.date, addDays(date, 3)),
    ),
  });
  const key = normalizeMerchant(merchant);
  return candidates.find((e) => normalizeMerchant(e.merchant) === key) ?? null;
}

/**
 * The one path every receipt takes, whatever channel it came in on:
 * store, read, pick company and category, check for duplicates, then file it
 * or send it to the review queue.
 */
export async function ingestReceipt(deps: PipelineDeps, req: IngestRequest): Promise<IngestResult> {
  const { db, storage, extractor } = deps;
  const today = req.today ?? new Date().toISOString().slice(0, 10);
  const user = await db.query.users.findFirst({ where: eq(users.id, req.userId) });
  if (!user) throw new Error("User not found");
  const allCompanies = await listCompanies(db, user.id);

  // 1. Company the sender told us about, if any.
  let company: Company | undefined;
  let companyFrom: "explicit" | "tag" | "rule" | "default" | null = null;
  if (req.companyId) {
    company = allCompanies.find((c) => c.id === req.companyId);
    if (company) companyFrom = "explicit";
  }
  let unknownTag: string | null = null;
  if (!company && req.companyCode) {
    company = await findCompanyByCode(db, user.id, req.companyCode);
    if (company) companyFrom = "tag";
    else unknownTag = req.companyCode;
  }

  // 2. Store the original.
  const fileKey = req.file ? await storage.put(req.file.data, { fileName: req.file.fileName, userId: user.id }) : null;
  const [receipt] = await db
    .insert(receipts)
    .values({
      userId: user.id,
      companyId: company?.id ?? null,
      source: req.source,
      fileKey,
      fileName: req.file?.fileName ?? null,
      mimeType: req.file?.mimeType ?? (req.text ? "text/plain" : null),
      rawText: req.text ?? null,
      status: "processing",
    })
    .returning();

  // 3. Read it.
  let input: ReceiptInput | null = null;
  if (req.file) input = toReceiptInput(req.file.data, req.file.mimeType);
  else if (req.text?.trim()) input = { kind: "text", text: req.text };
  const catList = await listCategories(db, user.id, company?.id);
  let fields: ExtractedReceipt;
  if (!input) {
    fields = emptyResult("This file type can't be read automatically. Please fill in the details.");
  } else {
    try {
      fields = await extractor.extract(input, { categories: catList.map((c) => c.name), today });
    } catch (e) {
      console.error("receipt extraction failed", receipt.id, e);
      fields = emptyResult("Reading this receipt failed. Please fill in the details.");
    }
  }

  const finish = async (
    status: Receipt["status"],
    reason: string | null,
    expense: Expense | null,
    message: string,
    companyId = company?.id ?? null,
  ): Promise<IngestResult> => {
    const [updated] = await db
      .update(receipts)
      .set({ status, reviewReason: reason, extracted: fields, companyId })
      .where(eq(receipts.id, receipt.id))
      .returning();
    return { receipt: updated, expense, status, message };
  };

  if (!fields.isReceipt) {
    return finish("needs_review", "This doesn't look like a receipt.", null, "That didn't look like a receipt, so I put it in your review queue.");
  }

  // 4. Company and category from learned rules, then the extractor's guess.
  const rule = fields.merchant ? await findRule(db, user.id, fields.merchant) : null;
  if (!company && rule?.companyId) {
    company = allCompanies.find((c) => c.id === rule.companyId);
    if (company) companyFrom = "rule";
  }
  if (!company && user.defaultCompanyId) {
    company = allCompanies.find((c) => c.id === user.defaultCompanyId);
    if (company) companyFrom = "default";
  }
  if (!company && allCompanies.length === 1) {
    company = allCompanies[0];
    companyFrom = "default";
  }

  let categoryId: string | null = null;
  if (rule?.categoryId) categoryId = rule.categoryId;
  else if (fields.category) categoryId = catList.find((c) => c.name === fields.category)?.id ?? null;
  const categoryName = categoryId
    ? (await db.query.categories.findFirst({ where: eq(categories.id, categoryId) }))?.name ?? null
    : null;

  const missing = [
    !fields.merchant && "merchant",
    !fields.date && "date",
    fields.totalCents == null && "total",
  ].filter(Boolean) as string[];

  if (!company || missing.length) {
    const why = !company ? "Which company is this for?" : `Couldn't read the ${missing.join(", ")}.`;
    return finish("needs_review", why, null, `${why} It's in your review queue.`);
  }

  // 5. Duplicates: same merchant and amount within 3 days, e.g. a photo and the emailed copy.
  const dup = await findDuplicate(db, company.id, fields.merchant!, fields.totalCents!, fields.date!);
  if (dup) {
    return finish(
      "duplicate",
      `Looks like a duplicate of ${dup.merchant} ${formatCents(dup.amountCents)} on ${dup.date}.`,
      null,
      `Looks like you already sent ${dup.merchant} ${formatCents(dup.amountCents)} on ${dup.date}, so I didn't add it twice.`,
    );
  }

  // 6. File it.
  const [expense] = await db
    .insert(expenses)
    .values({
      userId: user.id,
      companyId: company.id,
      receiptId: receipt.id,
      date: fields.date!,
      merchant: fields.merchant!,
      amountCents: fields.totalCents!,
      taxCents: fields.taxCents,
      categoryId,
      confidence: fields.confidence,
      note: fields.paymentLast4 ? `Card ending ${fields.paymentLast4}` : null,
    })
    .returning();

  const reasons: string[] = [];
  if (fields.confidence < REVIEW_CONFIDENCE) reasons.push("Some details were hard to read; please check them.");
  if (!categoryId) reasons.push("Pick a category.");
  if (companyFrom === "default" && allCompanies.length > 1) reasons.push(`Filed under ${company.name} by default; confirm the company.`);
  if (unknownTag) reasons.push(`No company has the tag #${unknownTag}.`);

  const summary = `Saved: ${expense.merchant} ${formatCents(expense.amountCents)}, ${categoryName ?? "Uncategorized"}, ${company.name}.`;
  if (reasons.length) {
    return finish("needs_review", reasons.join(" "), expense, `${summary} ${reasons.join(" ")}`);
  }
  return finish("ready", null, expense, summary);
}

/** Receipts and expenses that need the owner's attention. */
export async function reviewQueue(db: Db, userId: string) {
  const open = await db.query.receipts.findMany({
    where: and(eq(receipts.userId, userId), inArray(receipts.status, ["needs_review", "duplicate", "failed"])),
    orderBy: (r, { desc }) => desc(r.receivedAt),
  });
  // A dismissed duplicate keeps its status but has no open reason.
  const flagged = open.filter((r) => r.status !== "duplicate" || r.reviewReason);
  const ids = flagged.map((r) => r.id);
  const linked = ids.length ? await db.query.expenses.findMany({ where: inArray(expenses.receiptId, ids) }) : [];
  const byReceipt = new Map(linked.filter((e) => e.receiptId).map((e) => [e.receiptId!, e]));
  const companyNames = new Map(
    (await db.query.companies.findMany({ where: eq(companies.userId, userId) })).map((c) => [c.id, c.name]),
  );
  return flagged.map((r) => ({
    receipt: r,
    expense: byReceipt.get(r.id) ?? null,
    companyName: r.companyId ? companyNames.get(r.companyId) ?? null : null,
    extracted: (r.extracted ?? null) as ExtractedReceipt | null,
  }));
}

/** Close a review item. "duplicate" dismisses it without filing an expense. */
export async function resolveReceipt(db: Db, userId: string, receiptId: string, status: "ready" | "duplicate") {
  await db
    .update(receipts)
    .set({ status, reviewReason: null })
    .where(and(eq(receipts.id, receiptId), eq(receipts.userId, userId)));
}
