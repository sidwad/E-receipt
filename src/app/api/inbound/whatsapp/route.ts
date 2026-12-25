import { eq } from "drizzle-orm";
import { after } from "next/server";
import { getDb } from "@/db/client";
import { inboundWhatsapp } from "@/db/schema";
import { getExtractor } from "@/lib/extract";
import { userForPhone } from "@/lib/inbound/senders";
import {
  fetchMedia,
  isValidWhatsAppRequest,
  messagesFor,
  receiptMedia,
  sendReply,
  verifyChallenge,
  type WhatsAppMessage,
} from "@/lib/inbound/whatsapp";
import { ingestReceipt, parseCompanyTag } from "@/lib/pipeline";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const HELP = "I can only take receipts here. Send a photo or PDF of one, and add #code in its caption to pick the company.";
/** Message types that aren't someone writing to us, so they get no reply. */
const SILENT = new Set(["reaction", "system"]);

/** Meta calls this once, when the webhook is saved in the app dashboard. */
export async function GET(req: Request) {
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (!token) return new Response("WhatsApp is not configured", { status: 503 });
  const challenge = verifyChallenge(token, new URL(req.url).searchParams);
  if (challenge === null) return new Response("Wrong verify token", { status: 403 });
  return new Response(challenge, { headers: { "Content-Type": "text/plain" } });
}

/** Meta calls this for each message, and retries for up to 7 days when the answer isn't 200. */
export async function POST(req: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!secret || !phoneNumberId || !process.env.WHATSAPP_ACCESS_TOKEN) {
    return new Response("WhatsApp is not configured", { status: 503 });
  }
  const body = await req.text();
  if (!isValidWhatsAppRequest(secret, body, req.headers.get("x-hub-signature-256"))) {
    return new Response("Invalid signature", { status: 401 });
  }

  const db = await getDb();
  let failed = false;
  for (const message of messagesFor(JSON.parse(body), phoneNumberId)) {
    if (SILENT.has(message.type)) continue;
    if (!message.from) {
      console.warn("whatsapp message without a phone number ignored", message.id);
      continue;
    }
    const from = `+${message.from}`;
    const userId = await userForPhone(db, from);
    if (!userId) continue; // unknown sender: say nothing
    const seen = await db.query.inboundWhatsapp.findFirst({ where: eq(inboundWhatsapp.messageId, message.id) });
    if (seen) continue;

    // Download before answering, so that a failure here makes Meta try again.
    const media = receiptMedia(message);
    let data: Buffer | null = null;
    try {
      if (media) data = await fetchMedia(media.id);
    } catch (e) {
      console.error("whatsapp download failed", message.id, e);
      failed = true;
      continue;
    }
    const claimed = await db.insert(inboundWhatsapp).values({ messageId: message.id }).onConflictDoNothing().returning();
    if (!claimed.length) continue;

    // Reading a receipt can take longer than the webhook waits, so reply after answering.
    after(async () => {
      try {
        await sendReply(from, await handle(userId, message, data), message.id);
      } catch (e) {
        console.error("whatsapp reply failed", message.id, e);
      }
    });
  }
  return failed ? new Response("Could not download the file", { status: 502 }) : Response.json({ ok: true });
}

/**
 * WhatsApp only takes in receipts. It sits outside two-step sign-in, so it must never
 * answer questions about expenses or change them.
 */
async function handle(userId: string, message: WhatsAppMessage, data: Buffer | null): Promise<string> {
  const media = receiptMedia(message);
  if (!media) return HELP;
  if (!data) return "That file is over 15 MB, so I couldn't take it. Please send a smaller one.";
  const mimeType = media.mime_type!.toLowerCase().split(";")[0].trim();
  const ext = mimeType.split("/")[1].replace(/[^a-z0-9]/g, "") || "bin";
  try {
    const deps = { db: await getDb(), storage: getStorage(), extractor: getExtractor() };
    const { message: reply } = await ingestReceipt(deps, {
      userId,
      source: "whatsapp",
      companyCode: parseCompanyTag(media.caption ?? "").code,
      file: { data, mimeType, fileName: media.filename || `whatsapp-receipt.${ext}` },
    });
    return reply;
  } catch (e) {
    console.error("whatsapp receipt failed", message.id, e);
    return "Something went wrong saving that receipt. Please send it again.";
  }
}
