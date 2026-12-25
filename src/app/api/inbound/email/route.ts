import { eq } from "drizzle-orm";
import { after } from "next/server";
import { getDb } from "@/db/client";
import { inboundEmails, type Company } from "@/db/schema";
import { findCompanyByAlias } from "@/lib/companies";
import { getExtractor } from "@/lib/extract";
import { bareAddress, fetchEmailContent, inboundAliases } from "@/lib/inbound/email";
import { isValidResendRequest, type ResendEvent } from "@/lib/inbound/resend";
import { isAllowedEmail } from "@/lib/inbound/senders";
import { ingestReceipt } from "@/lib/pipeline";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Resend calls this for each `email.received` event, and retries when the answer isn't 2xx. */
export async function POST(req: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  const domain = process.env.INBOUND_EMAIL_DOMAIN;
  if (!secret || !domain || !process.env.RESEND_API_KEY) {
    return new Response("Email is not configured", { status: 503 });
  }
  const body = await req.text();
  if (!isValidResendRequest(secret, req.headers, body)) return new Response("Invalid signature", { status: 401 });
  const event = JSON.parse(body) as ResendEvent;
  if (event.type !== "email.received") return Response.json({ ok: true });

  const email = event.data;
  const db = await getDb();
  const companies: Company[] = [];
  for (const alias of inboundAliases(email, domain)) {
    const company = await findCompanyByAlias(db, alias);
    if (company && (await isAllowedEmail(db, company.userId, bareAddress(email.from ?? "")))) companies.push(company);
  }
  // Unknown alias or a sender who isn't the owner: accept and drop, so Resend doesn't retry.
  if (!companies.length) return Response.json({ ok: true });

  // Download before answering, so that a failure here makes Resend try again.
  let content;
  try {
    content = await fetchEmailContent(email.email_id);
  } catch (e) {
    console.error("email download failed", email.email_id, e);
    return new Response("Could not download the email", { status: 502 });
  }
  const claimed = await db.insert(inboundEmails).values({ emailId: email.email_id }).onConflictDoNothing().returning();
  if (!claimed.length) return Response.json({ ok: true });

  // Reading receipts can take longer than the webhook waits, so answer now and process after.
  after(async () => {
    try {
      const deps = { db, storage: getStorage(), extractor: getExtractor() };
      // HTML-only receipts (Amazon, Uber...): keep the text as the evidence.
      const text = `Subject: ${email.subject ?? ""}\n\n${content.bodyText}`;
      const files = content.attachments.length
        ? content.attachments
        : content.bodyText
          ? [{ data: Buffer.from(text, "utf8"), mimeType: "text/plain", fileName: "email-receipt.txt" }]
          : [];
      for (const company of companies) {
        for (const file of files) {
          await ingestReceipt(deps, { userId: company.userId, source: "email", companyId: company.id, file });
        }
      }
    } catch (e) {
      console.error("email receipt failed", email.email_id, e);
      // Let a replay from Resend's dashboard take it in again.
      await db.delete(inboundEmails).where(eq(inboundEmails.emailId, email.email_id));
    }
  });
  return Response.json({ ok: true });
}
