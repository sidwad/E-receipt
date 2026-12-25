import { createHmac } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createLocalDb, type Db } from "@/db/client";
import { receipts } from "@/db/schema";
import { createCompany, inboundAddress } from "../companies";
import { ManualExtractor } from "../extract";
import { ensureUser } from "../users";

const state = vi.hoisted(() => ({ db: undefined as unknown, work: [] as Promise<void>[], stored: [] as string[], failStorage: false }));
vi.mock("next/server", () => ({ after: (fn: () => Promise<void>) => void state.work.push(fn()) }));
vi.mock("@/db/client", async (original) => ({ ...(await original<object>()), getDb: async () => state.db }));
vi.mock("@/lib/storage", () => ({
  getStorage: () => ({
    put: async (data: Buffer) => {
      if (state.failStorage) throw new Error("disk full");
      state.stored.push(data.toString());
      return "key";
    },
    get: async () => null,
  }),
}));
vi.mock("@/lib/extract", async (original) => ({ ...(await original<object>()), getExtractor: () => new ManualExtractor() }));

const { POST } = await import("@/app/api/inbound/email/route");
const KEY = Buffer.from("signing key");
const CDN = "https://cdn.resend.app/e1/";
let db: Db;
let to: string;
let calls: { url: string; auth: string | null }[];
let attachments: object[];
let apiStatus: number;

beforeEach(async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("RESEND_WEBHOOK_SECRET", `whsec_${KEY.toString("base64")}`);
  vi.stubEnv("INBOUND_EMAIL_DOMAIN", "abc.resend.app");
  vi.spyOn(console, "error").mockImplementation(() => {});
  calls = [];
  attachments = [];
  apiStatus = 200;
  state.stored = [];
  state.failStorage = false;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, auth: new Headers(init?.headers).get("authorization") });
    if (url.startsWith(CDN)) return new Response(`file ${url.slice(CDN.length)}`);
    if (apiStatus !== 200) return new Response("no", { status: apiStatus });
    if (url.includes("/attachments")) return Response.json({ object: "list", has_more: false, data: attachments });
    return Response.json({ text: null, html: "<p>Total&nbsp;<b>$84.12</b></p>" });
  });
  state.db = db = await createLocalDb();
  const user = await ensureUser(db, { name: "Owner", email: "owner@example.com" });
  to = inboundAddress(await createCompany(db, user.id, { name: "Acme", entityType: "sole_prop" }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function deliver(data: object = {}, opts: { key?: Buffer; type?: string } = {}) {
  const body = JSON.stringify({
    type: opts.type ?? "email.received",
    data: { email_id: "e1", from: "owner@example.com", to: [to], subject: "Fwd: receipt", ...data },
  });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac("sha256", opts.key ?? KEY).update(`msg_1.${ts}.${body}`).digest("base64");
  const headers = { "svix-id": "msg_1", "svix-timestamp": ts, "svix-signature": `v1,${sig}` };
  const res = await POST(new Request("https://app.example.com/api/inbound/email", { method: "POST", headers, body }));
  await Promise.all(state.work.splice(0));
  return res.status;
}

const pdf = { filename: "r.pdf", content_type: "application/pdf", size: 10, download_url: `${CDN}r.pdf` };

it("downloads receipt attachments and files them under the company", async () => {
  attachments = [
    pdf,
    { filename: "logo.svg", content_type: "image/svg+xml", size: 10, download_url: `${CDN}logo.svg` },
    { filename: "huge.pdf", content_type: "application/pdf", size: 16 * 1024 * 1024, download_url: `${CDN}huge.pdf` },
  ];
  expect(await deliver()).toBe(200);
  expect(state.stored).toEqual(["file r.pdf"]);
  const [receipt] = await db.select().from(receipts);
  expect(receipt).toMatchObject({ source: "email", fileName: "r.pdf", mimeType: "application/pdf" });
  expect(receipt.companyId).toBeTruthy();
  // The API key goes to Resend's API only, not to the download link.
  for (const c of calls) expect(c.auth).toBe(c.url.startsWith("https://api.resend.com/") ? "Bearer re_test" : null);
});

it("keeps the text of an email with no attachments", async () => {
  expect(await deliver()).toBe(200);
  expect(state.stored).toEqual(["Subject: Fwd: receipt\n\nTotal $84.12"]);
});

it("fetches nothing for a bad signature, stranger, unknown address or other event", async () => {
  expect(await deliver({}, { key: Buffer.from("other") })).toBe(401);
  expect(await deliver({ from: "stranger@example.com" })).toBe(200);
  expect(await deliver({ to: ["nobody@abc.resend.app"] })).toBe(200);
  expect(await deliver({}, { type: "email.sent" })).toBe(200);
  expect(calls).toHaveLength(0);
  expect(await db.select().from(receipts)).toHaveLength(0);
});

it("asks Resend to retry when the download fails, then takes the email in once", async () => {
  attachments = [pdf];
  apiStatus = 500;
  expect(await deliver()).toBe(502);
  apiStatus = 200;
  expect(await deliver()).toBe(200);
  expect(await deliver()).toBe(200);
  expect(await db.select().from(receipts)).toHaveLength(1);
});

it("can be replayed after saving a receipt fails", async () => {
  attachments = [pdf];
  state.failStorage = true;
  await deliver();
  state.failStorage = false;
  await deliver();
  expect(await db.select().from(receipts)).toHaveLength(1);
});

it("is off until it is configured", async () => {
  vi.stubEnv("RESEND_WEBHOOK_SECRET", "");
  expect(await deliver()).toBe(503);
});
