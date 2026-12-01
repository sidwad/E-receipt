import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { getDb } from "@/db/client";
import { findCompanyByAlias } from "@/lib/companies";
import { getExtractor } from "@/lib/extract";
import { parsePostmark, type PostmarkInbound } from "@/lib/inbound/email";
import { isAllowedEmail } from "@/lib/inbound/senders";
import { ingestReceipt } from "@/lib/pipeline";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Postmark calls https://inbound:<INBOUND_WEBHOOK_SECRET>@<host>/api/inbound/email */
function authorized(req: Request): boolean {
  const secret = process.env.INBOUND_WEBHOOK_SECRET;
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  if (!header.startsWith("Basic ")) return false;
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const given = Buffer.from(decoded.slice(decoded.indexOf(":") + 1));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(req: Request) {
  if (!authorized(req)) return new Response("Unauthorized", { status: 401 });
  const payload = (await req.json()) as PostmarkInbound;
  const email = parsePostmark(payload, process.env.INBOUND_EMAIL_DOMAIN || "receipts.example.com");
  const db = await getDb();
  const deps = { db, storage: getStorage(), extractor: getExtractor() };

  // Reading receipts can take longer than the webhook waits, so answer now and process after.
  after(async () => {
    for (const alias of email.aliases) {
      try {
        await processAlias(alias);
      } catch (e) {
        console.error("email receipt failed", e);
      }
    }
  });
  return Response.json({ accepted: email.aliases.length });

  async function processAlias(alias: string) {
    const company = await findCompanyByAlias(db, alias);
    // Unknown alias or a sender who isn't the owner: accept and drop, so the
    // sender learns nothing and Postmark doesn't retry.
    if (!company || !(await isAllowedEmail(db, company.userId, email.from))) return;
    const base = { userId: company.userId, source: "email" as const, companyId: company.id };
    if (email.attachments.length) {
      for (const a of email.attachments) {
        await ingestReceipt(deps, { ...base, file: a });
      }
    } else if (email.bodyText) {
      // HTML-only receipts (Amazon, Uber...): keep the text as the evidence.
      const text = `Subject: ${email.subject}\n\n${email.bodyText}`;
      const file = { data: Buffer.from(text, "utf8"), mimeType: "text/plain", fileName: "email-receipt.txt" };
      await ingestReceipt(deps, { ...base, file });
    }
  }
}
