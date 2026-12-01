"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { and, eq } from "drizzle-orm";
import { expenses, receipts, type EntityType, type TaxForm } from "@/db/schema";
import { runAssistant } from "@/lib/assistant";
import { getExtractor } from "@/lib/extract";
import { ingestReceipt, resolveReceipt } from "@/lib/pipeline";
import { learnRule } from "@/lib/rules";
import { createCompany } from "@/lib/companies";
import { createExpense, deleteExpense, updateExpense } from "@/lib/expenses";
import { parseDollars } from "@/lib/money";
import { currentUser } from "@/lib/session";
import { getStorage } from "@/lib/storage";

const MAX_UPLOAD = 15 * 1024 * 1024;

function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim() : "";
}

export type ActionState = { error?: string; ok?: string };

export async function createCompanyAction(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await currentUser();
  const db = await getDb();
  try {
    await createCompany(db, user.id, {
      name: str(form, "name"),
      shortCode: str(form, "shortCode") || undefined,
      entityType: str(form, "entityType") as EntityType,
      taxForm: (str(form, "taxForm") || undefined) as TaxForm | undefined,
      taxId: str(form, "taxId") || null,
    });
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/", "layout");
  return { ok: "Company added" };
}

async function saveUpload(userId: string, file: FormDataEntryValue | null, companyId: string) {
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > MAX_UPLOAD) throw new Error("Receipt file is larger than 15 MB");
  if (!/^(image\/|application\/pdf$)/.test(file.type)) throw new Error("Receipt must be an image or PDF");
  const db = await getDb();
  const key = await getStorage().put(Buffer.from(await file.arrayBuffer()), { fileName: file.name, userId });
  const [row] = await db
    .insert(receipts)
    .values({ userId, companyId, source: "manual", fileKey: key, fileName: file.name, mimeType: file.type, status: "ready" })
    .returning();
  return row.id;
}

export async function createExpenseAction(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await currentUser();
  const db = await getDb();
  const amountCents = parseDollars(str(form, "amount"));
  if (amountCents == null) return { error: "Enter the amount like 84.12" };
  const companyId = str(form, "companyId");
  try {
    const receiptId = await saveUpload(user.id, form.get("receipt"), companyId);
    await createExpense(db, user.id, {
      companyId,
      date: str(form, "date"),
      merchant: str(form, "merchant"),
      amountCents,
      categoryId: str(form, "categoryId") || null,
      note: str(form, "note") || null,
      receiptId,
    });
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/", "layout");
  return { ok: "Expense saved" };
}

export async function updateExpenseAction(id: string, _: ActionState, form: FormData): Promise<ActionState> {
  const user = await currentUser();
  const db = await getDb();
  const amountCents = parseDollars(str(form, "amount"));
  if (amountCents == null) return { error: "Enter the amount like 84.12" };
  const companyId = str(form, "companyId");
  try {
    const receiptId = await saveUpload(user.id, form.get("receipt"), companyId);
    await updateExpense(
      db,
      user.id,
      id,
      {
        companyId,
        date: str(form, "date"),
        merchant: str(form, "merchant"),
        amountCents,
        categoryId: str(form, "categoryId") || null,
        note: str(form, "note") || null,
        isDeductible: form.get("isDeductible") === "on",
        ...(receiptId ? { receiptId } : {}),
      },
      { remember: form.get("remember") === "on" },
    );
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/", "layout");
  redirect(`/expenses?company=${companyId}&year=${str(form, "date").slice(0, 4)}`);
}

export async function deleteExpenseAction(id: string, returnTo: string): Promise<void> {
  const user = await currentUser();
  await deleteExpense(await getDb(), user.id, id);
  revalidatePath("/", "layout");
  redirect(returnTo.startsWith("/") ? returnTo : "/expenses");
}

// ---- Receipt capture and review ----

export async function captureAction(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await currentUser();
  const db = await getDb();
  const files = form.getAll("receipt").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return { error: "Take or choose a photo first" };
  const messages: string[] = [];
  for (const file of files) {
    if (file.size > MAX_UPLOAD) {
      messages.push(`${file.name}: larger than 15 MB`);
      continue;
    }
    const r = await ingestReceipt(
      { db, storage: getStorage(), extractor: getExtractor() },
      {
        userId: user.id,
        source: "photo",
        companyId: str(form, "companyId") || null,
        file: { data: Buffer.from(await file.arrayBuffer()), mimeType: file.type || "application/octet-stream", fileName: file.name },
      },
    );
    messages.push(r.message);
  }
  revalidatePath("/", "layout");
  return { ok: messages.join("\n") };
}

export async function resolveReviewAction(receiptId: string, _: ActionState, form: FormData): Promise<ActionState> {
  const user = await currentUser();
  const db = await getDb();
  const amountCents = parseDollars(str(form, "amount"));
  if (amountCents == null) return { error: "Enter the amount like 84.12" };
  const values = {
    companyId: str(form, "companyId"),
    date: str(form, "date"),
    merchant: str(form, "merchant"),
    amountCents,
    categoryId: str(form, "categoryId") || null,
  };
  try {
    const receipt = await db.query.receipts.findFirst({
      where: and(eq(receipts.id, receiptId), eq(receipts.userId, user.id)),
    });
    if (!receipt) return { error: "Receipt not found" };
    const existing = await db.query.expenses.findFirst({
      where: and(eq(expenses.receiptId, receiptId), eq(expenses.userId, user.id)),
    });
    if (existing) await updateExpense(db, user.id, existing.id, values, { remember: true });
    else {
      const e = await createExpense(db, user.id, { ...values, receiptId });
      await learnRule(db, user.id, e.merchant, { companyId: e.companyId, categoryId: e.categoryId });
    }
    await resolveReceipt(db, user.id, receiptId, "ready");
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/", "layout");
  return { ok: "Filed" };
}

export async function dismissReviewAction(receiptId: string): Promise<void> {
  const user = await currentUser();
  await resolveReceipt(await getDb(), user.id, receiptId, "duplicate");
  revalidatePath("/", "layout");
}

// ---- Chat assistant ----

export async function chatAction(message: string): Promise<{ reply: string }> {
  const text = message.trim().slice(0, 2000);
  if (!text) return { reply: "" };
  if (!process.env.ANTHROPIC_API_KEY) {
    return { reply: "The assistant needs an Anthropic API key (ANTHROPIC_API_KEY) before it can answer." };
  }
  const user = await currentUser();
  const { text: reply } = await runAssistant(await getDb(), user.id, text, "app");
  revalidatePath("/", "layout");
  return { reply };
}
