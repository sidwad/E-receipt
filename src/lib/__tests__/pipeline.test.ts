import { beforeEach, describe, expect, it } from "vitest";
import { createLocalDb, type Db } from "@/db/client";
import { createCompany } from "../companies";
import { updateExpense } from "../expenses";
import type { ExtractedReceipt, ReceiptExtractor } from "../extract";
import { ingestReceipt, parseCompanyTag, reviewQueue, type PipelineDeps } from "../pipeline";
import type { Storage } from "../storage";
import { ensureUser } from "../users";
import { listCategories } from "../categories";

class MemoryStorage implements Storage {
  files = new Map<string, Buffer>();
  async put(data: Buffer, opts: { fileName: string; userId: string }) {
    const key = `${opts.userId}/${this.files.size}-${opts.fileName}`;
    this.files.set(key, data);
    return key;
  }
  async get(key: string) {
    return this.files.get(key) ?? null;
  }
}

class FakeExtractor implements ReceiptExtractor {
  next: Partial<ExtractedReceipt> = {};
  seen: string[][] = [];
  async extract(_: unknown, ctx: { categories: string[] }): Promise<ExtractedReceipt> {
    this.seen.push(ctx.categories);
    return {
      isReceipt: true,
      merchant: "Shell",
      date: "2026-03-14",
      totalCents: 5210,
      taxCents: null,
      paymentLast4: "4242",
      category: "Auto: Fuel",
      confidence: 0.95,
      notes: null,
      ...this.next,
    };
  }
}

const png = { data: Buffer.from("fake"), mimeType: "image/png", fileName: "r.png" };
let db: Db;
let deps: PipelineDeps;
let fake: FakeExtractor;
let userId: string;

beforeEach(async () => {
  db = await createLocalDb();
  fake = new FakeExtractor();
  deps = { db, storage: new MemoryStorage(), extractor: fake };
  userId = (await ensureUser(db, { name: "Owner", email: "owner@example.com" })).id;
});

describe("parseCompanyTag", () => {
  it("finds the tag and strips it", () => {
    expect(parseCompanyTag("#Acme lunch 23.50")).toEqual({ code: "acme", rest: "lunch 23.50" });
    expect(parseCompanyTag("lunch 23.50")).toEqual({ code: null, rest: "lunch 23.50" });
  });
});

describe("ingestReceipt", () => {
  it("files a clear receipt under the tagged company", async () => {
    await createCompany(db, userId, { name: "Acme", shortCode: "acme", entityType: "sole_prop" });
    const birch = await createCompany(db, userId, { name: "Birchwood", shortCode: "birch", entityType: "s_corp" });
    const r = await ingestReceipt(deps, { userId, source: "whatsapp", file: png, companyCode: "birch" });
    expect(r.status).toBe("ready");
    expect(r.expense?.companyId).toBe(birch.id);
    expect(r.expense?.amountCents).toBe(5210);
    expect(r.message).toBe("Saved: Shell $52.10, Auto: Fuel, Birchwood.");
  });

  it("asks to confirm the company when it fell back to the default", async () => {
    await createCompany(db, userId, { name: "Acme", entityType: "sole_prop" });
    await createCompany(db, userId, { name: "Birchwood", entityType: "s_corp" });
    const r = await ingestReceipt(deps, { userId, source: "photo", file: png });
    expect(r.status).toBe("needs_review");
    expect(r.receipt.reviewReason).toMatch(/confirm the company/);
    expect((await reviewQueue(db, userId)).length).toBe(1);
  });

  it("uses a learned rule for company and category", async () => {
    const acme = await createCompany(db, userId, { name: "Acme", entityType: "sole_prop" });
    const birch = await createCompany(db, userId, { name: "Birchwood", entityType: "s_corp" });
    fake.next = { merchant: "Adobe", totalCents: 5999, category: null };
    const first = await ingestReceipt(deps, { userId, source: "email", file: png, companyId: acme.id });
    const software = (await listCategories(db, userId)).find((c) => c.name === "Software and subscriptions")!;
    await updateExpense(db, userId, first.expense!.id, { companyId: birch.id, categoryId: software.id }, { remember: true });

    fake.next = { merchant: "ADOBE INC", totalCents: 5999, date: "2026-04-14", category: null };
    const second = await ingestReceipt(deps, { userId, source: "photo", file: png });
    expect(second.status).toBe("ready");
    expect(second.expense?.companyId).toBe(birch.id);
    expect(second.expense?.categoryId).toBe(software.id);
  });

  it("catches a duplicate of the same purchase", async () => {
    const acme = await createCompany(db, userId, { name: "Acme", entityType: "sole_prop" });
    await ingestReceipt(deps, { userId, source: "photo", file: png, companyId: acme.id });
    fake.next = { merchant: "SHELL OIL 57442", date: "2026-03-15" };
    const again = await ingestReceipt(deps, { userId, source: "email", file: png, companyId: acme.id });
    expect(again.status).toBe("duplicate");
    expect(again.expense).toBeNull();
  });

  it("sends unreadable receipts to review without an expense", async () => {
    await createCompany(db, userId, { name: "Acme", entityType: "sole_prop" });
    fake.next = { totalCents: null, confidence: 0.2 };
    const r = await ingestReceipt(deps, { userId, source: "photo", file: png });
    expect(r.status).toBe("needs_review");
    expect(r.expense).toBeNull();
    expect(r.receipt.reviewReason).toMatch(/total/);
  });

  it("survives an extractor failure", async () => {
    await createCompany(db, userId, { name: "Acme", entityType: "sole_prop" });
    deps.extractor = { extract: async () => { throw new Error("boom"); } };
    const r = await ingestReceipt(deps, { userId, source: "photo", file: png });
    expect(r.status).toBe("needs_review");
  });
});
