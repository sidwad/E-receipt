import { getDb } from "@/db/client";
import { getExtractor } from "@/lib/extract";
import { userForPhone } from "@/lib/inbound/senders";
import { fetchTwilioMedia, isValidTwilioRequest, mediaFromParams, twiml } from "@/lib/inbound/twilio";
import { ingestReceipt, parseCompanyTag } from "@/lib/pipeline";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function xml(body: string, status = 200) {
  return new Response(body, { status, headers: { "Content-Type": "text/xml" } });
}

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
  const url = new URL(new URL(req.url).pathname + new URL(req.url).search, base).toString();
  if (!isValidTwilioRequest(token, url, params, req.headers.get("x-twilio-signature"))) {
    return new Response("Invalid signature", { status: 403 });
  }

  const db = await getDb();
  const userId = await userForPhone(db, params.From ?? "");
  if (!userId) return xml(twiml(null)); // unknown sender: say nothing

  const { code, rest } = parseCompanyTag(params.Body ?? "");
  const deps = { db, storage: getStorage(), extractor: getExtractor() };
  const media = mediaFromParams(params);
  const replies: string[] = [];

  if (media.length) {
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
  } else if (rest) {
    // A text with no picture, e.g. "lunch with client 42.50 #acme": a manual expense with no receipt.
    const r = await ingestReceipt(deps, { userId, source: "sms", companyCode: code, text: rest });
    replies.push(r.message);
  } else {
    replies.push("Send a photo of a receipt, and add #code to pick the company.");
  }
  return xml(twiml(replies.join("\n")));
}
