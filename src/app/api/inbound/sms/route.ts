import { after } from "next/server";
import { getDb } from "@/db/client";
import { getExtractor } from "@/lib/extract";
import { userForPhone } from "@/lib/inbound/senders";
import { fetchTwilioMedia, isValidTwilioRequest, mediaFromParams, sendSms, twiml } from "@/lib/inbound/twilio";
import { ingestReceipt, parseCompanyTag } from "@/lib/pipeline";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function xml(body: string, status = 200) {
  return new Response(body, { status, headers: { "Content-Type": "text/xml" } });
}

/**
 * Twilio expects an answer within 15 seconds, and reading a receipt can take
 * longer, so we answer at once and text the result back.
 */
export async function POST(req: Request) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  const base = process.env.PUBLIC_BASE_URL;
  if (!token || !base) return new Response("SMS is not configured", { status: 503 });

  const form = await req.formData();
  const params: Record<string, string> = {};
  form.forEach((v, k) => {
    if (typeof v === "string") params[k] = v;
  });
  // Twilio signs the public URL it called, which differs from req.url behind a proxy.
  const incoming = new URL(req.url);
  const url = new URL(incoming.pathname + incoming.search, base).toString();
  if (!isValidTwilioRequest(token, url, params, req.headers.get("x-twilio-signature"))) {
    return new Response("Invalid signature", { status: 403 });
  }

  const db = await getDb();
  const from = params.From ?? "";
  const userId = await userForPhone(db, from);
  if (!userId) return xml(twiml(null)); // unknown sender: say nothing

  after(async () => {
    try {
      const reply = await handleText(userId, params);
      await sendSms(from, reply);
    } catch (e) {
      console.error("sms handling failed", e);
    }
  });
  return xml(twiml(null));
}

async function handleText(userId: string, params: Record<string, string>): Promise<string> {
  const db = await getDb();
  const { code } = parseCompanyTag(params.Body ?? "");
  const deps = { db, storage: getStorage(), extractor: getExtractor() };
  const media = mediaFromParams(params);

  // Texts only take in receipts. They sit outside two-step sign-in, so they must never
  // answer questions about expenses or change them.
  if (!media.length) return "I can only take receipts by text. Send a photo of one, and add #code to pick the company.";

  const replies: string[] = [];
  for (const [i, m] of media.entries()) {
    try {
      const data = await fetchTwilioMedia(m.url);
      const ext = m.mimeType.split("/")[1]?.replace(/[^a-z0-9]/g, "") || "bin";
      const r = await ingestReceipt(deps, {
        userId,
        source: "sms",
        companyCode: code,
        file: { data, mimeType: m.mimeType, fileName: `text-receipt-${i + 1}.${ext}` },
      });
      replies.push(r.message);
    } catch (e) {
      console.error("sms media failed", e);
      replies.push("I couldn't download one of the pictures. Please try sending it again.");
    }
  }
  return replies.join("\n");
}
