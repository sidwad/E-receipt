import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createLocalDb, type Db } from "@/db/client";
import { chatMessages, expenses, receipts } from "@/db/schema";
import { createCompany } from "../companies";
import { createExpense } from "../expenses";
import { ManualExtractor } from "../extract";
import { twilioSignature } from "../inbound/twilio";
import { ensureUser } from "../users";

const state = vi.hoisted(() => ({ db: undefined as unknown, work: [] as Promise<void>[] }));
vi.mock("next/server", () => ({ after: (fn: () => Promise<void>) => void state.work.push(fn()) }));
vi.mock("@/db/client", async (original) => ({ ...(await original<object>()), getDb: async () => state.db }));
vi.mock("@/lib/storage", () => ({ getStorage: () => ({ put: async () => "key", get: async () => null }) }));
vi.mock("@/lib/extract", async (original) => ({ ...(await original<object>()), getExtractor: () => new ManualExtractor() }));

const { POST } = await import("@/app/api/inbound/sms/route");
const PHONE = "+15551234567";
let db: Db;
let sent: string[];
let fetched: string[];

beforeEach(async () => {
  vi.stubEnv("TWILIO_AUTH_TOKEN", "token");
  vi.stubEnv("TWILIO_ACCOUNT_SID", "AC1");
  vi.stubEnv("TWILIO_PHONE_NUMBER", "+15550000000");
  vi.stubEnv("PUBLIC_BASE_URL", "https://app.example.com");
  vi.stubEnv("OWNER_PHONE", PHONE);
  vi.stubEnv("OWNER_EMAIL", "owner@example.com");
  // With a key set, the assistant would be able to answer if texts still reached it.
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
  sent = [];
  fetched = [];
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    fetched.push(String(url));
    if (String(url).endsWith("/Messages.json")) sent.push((init!.body as URLSearchParams).get("Body")!);
    return new Response("image");
  });
  state.db = db = await createLocalDb();
  const user = await ensureUser(db, { name: "Owner", email: "owner@example.com" });
  const acme = await createCompany(db, user.id, { name: "Acme", entityType: "sole_prop" });
  await createExpense(db, user.id, { companyId: acme.id, date: "2026-03-14", merchant: "Shell", amountCents: 5210 });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function text(params: Record<string, string>) {
  const url = "https://app.example.com/api/inbound/sms";
  const all = { From: PHONE, ...params };
  const res = await POST(
    new Request(url, {
      method: "POST",
      headers: { "x-twilio-signature": twilioSignature("token", url, all) },
      body: new URLSearchParams(all),
    }),
  );
  await Promise.all(state.work.splice(0));
  return res;
}

it("does not answer questions or record anything from a text without a picture", async () => {
  for (const Body of ["How much did I spend at Shell?", "undo", "Lunch 42.50 #acme"]) await text({ Body });
  expect(sent).toHaveLength(3);
  for (const reply of sent) expect(reply).toMatch(/^I can only take receipts by text/);
  expect(fetched.every((u) => u.startsWith("https://api.twilio.com/"))).toBe(true);
  expect(await db.select().from(chatMessages)).toHaveLength(0);
  expect(await db.select().from(receipts)).toHaveLength(0);
  expect(await db.select().from(expenses)).toHaveLength(1);
});

it("takes in a picture, ignoring any question sent with it", async () => {
  await text({ Body: "How much did I spend? #acme", NumMedia: "1", MediaUrl0: "https://api.twilio.com/m/1", MediaContentType0: "image/jpeg" });
  const [receipt] = await db.select().from(receipts);
  expect(receipt.source).toBe("sms");
  expect(sent).toHaveLength(1);
  expect(sent[0]).not.toContain("52.10");
  expect(await db.select().from(chatMessages)).toHaveLength(0);
});
