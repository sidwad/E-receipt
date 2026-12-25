import { createHmac } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createLocalDb, type Db } from "@/db/client";
import { chatMessages, companies, expenses, receipts } from "@/db/schema";
import { createCompany } from "../companies";
import { createExpense } from "../expenses";
import { ManualExtractor } from "../extract";
import { ensureUser } from "../users";

const state = vi.hoisted(() => ({ db: undefined as unknown, work: [] as Promise<void>[] }));
vi.mock("next/server", () => ({ after: (fn: () => Promise<void>) => void state.work.push(fn()) }));
vi.mock("@/db/client", async (original) => ({ ...(await original<object>()), getDb: async () => state.db }));
vi.mock("@/lib/storage", () => ({ getStorage: () => ({ put: async () => "key", get: async () => null }) }));
vi.mock("@/lib/extract", async (original) => ({ ...(await original<object>()), getExtractor: () => new ManualExtractor() }));

const { GET, POST } = await import("@/app/api/inbound/whatsapp/route");
const URL_ = "https://app.example.com/api/inbound/whatsapp";
const PHOTO = { type: "image", image: { id: "media1", mime_type: "image/jpeg", caption: "How much did I spend? #beta" } };
let db: Db;
let sent: { to: string; text: { body: string } }[];
let mediaStatus: number;
let fileSize: number;

beforeEach(async () => {
  vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "100");
  vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "token");
  vi.stubEnv("WHATSAPP_APP_SECRET", "secret");
  vi.stubEnv("WHATSAPP_VERIFY_TOKEN", "verify");
  vi.stubEnv("OWNER_PHONE", "(555) 123-4567");
  vi.stubEnv("OWNER_EMAIL", "owner@example.com");
  // With a key set, the assistant would be able to answer if messages reached it.
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
  sent = [];
  mediaStatus = 200;
  fileSize = 5;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer token");
    if (url === "https://graph.facebook.com/v27.0/100/messages") {
      sent.push(JSON.parse(init!.body as string));
      return Response.json({});
    }
    if (url === "https://graph.facebook.com/v27.0/media1") {
      return Response.json({ url: "https://lookaside.fbsbx.com/m", file_size: fileSize });
    }
    if (url === "https://lookaside.fbsbx.com/m") return new Response("image", { status: mediaStatus });
    throw new Error(`Unexpected request: ${url}`);
  });
  state.db = db = await createLocalDb();
  const user = await ensureUser(db, { name: "Owner", email: "owner@example.com" });
  const acme = await createCompany(db, user.id, { name: "Acme", entityType: "sole_prop" });
  await createCompany(db, user.id, { name: "Beta", entityType: "sole_prop" });
  await createExpense(db, user.id, { companyId: acme.id, date: "2026-03-14", merchant: "Shell", amountCents: 5210 });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function send(message: object, { secret = "secret", number = "100" } = {}) {
  const body = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: number },
              messages: [{ id: "wamid.1", from: "15551234567", ...message }],
            },
          },
        ],
      },
    ],
  });
  const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  const res = await POST(new Request(URL_, { method: "POST", headers: { "x-hub-signature-256": signature }, body }));
  await Promise.all(state.work.splice(0));
  return res;
}

it("answers Meta's webhook check only with the right token", async () => {
  const check = (token: string) => GET(new Request(`${URL_}?hub.mode=subscribe&hub.challenge=42&hub.verify_token=${token}`));
  expect(await (await check("verify")).text()).toBe("42");
  expect((await check("wrong")).status).toBe(403);
});

it("does not answer questions or record anything from a message without a receipt", async () => {
  for (const [i, body] of ["How much did I spend at Shell?", "undo", "Lunch 42.50 #acme"].entries()) {
    await send({ id: `wamid.t${i}`, type: "text", text: { body } });
  }
  expect(sent).toHaveLength(3);
  for (const reply of sent) expect(reply.text.body).toMatch(/^I can only take receipts here/);
  expect(await db.select().from(chatMessages)).toHaveLength(0);
  expect(await db.select().from(receipts)).toHaveLength(0);
  expect(await db.select().from(expenses)).toHaveLength(1);
});

it("files a photo under the company in its caption, ignoring any question sent with it", async () => {
  expect((await send(PHOTO)).status).toBe(200);
  const [receipt] = await db.select().from(receipts);
  const beta = (await db.select().from(companies)).find((c) => c.shortCode === "beta")!;
  expect(receipt).toMatchObject({ source: "whatsapp", companyId: beta.id, mimeType: "image/jpeg" });
  expect(sent).toHaveLength(1);
  expect(sent[0].to).toBe("+15551234567");
  expect(sent[0].text.body).not.toContain("52.10");
  expect(await db.select().from(chatMessages)).toHaveLength(0);
});

it("takes a message in once, even when Meta delivers it twice", async () => {
  await send(PHOTO);
  await send(PHOTO);
  expect(await db.select().from(receipts)).toHaveLength(1);
  expect(sent).toHaveLength(1);
});

it("asks Meta to retry when the photo can't be downloaded", async () => {
  mediaStatus = 500;
  expect((await send(PHOTO)).status).toBe(502);
  expect(await db.select().from(receipts)).toHaveLength(0);
  mediaStatus = 200;
  expect((await send(PHOTO)).status).toBe(200);
  expect(await db.select().from(receipts)).toHaveLength(1);
});

it("turns down files over the size limit", async () => {
  fileSize = 16 * 1024 * 1024;
  await send(PHOTO);
  expect(sent[0].text.body).toMatch(/over 15 MB/);
  expect(await db.select().from(receipts)).toHaveLength(0);
});

it("ignores strangers, other numbers, reactions and bad signatures", async () => {
  expect((await send({ ...PHOTO, from: "15559999999" })).status).toBe(200);
  expect((await send({ ...PHOTO, from: undefined })).status).toBe(200);
  expect((await send(PHOTO, { number: "200" })).status).toBe(200);
  expect((await send({ type: "reaction" })).status).toBe(200);
  expect((await send(PHOTO, { secret: "wrong" })).status).toBe(401);
  expect(sent).toHaveLength(0);
  expect(await db.select().from(receipts)).toHaveLength(0);
});
