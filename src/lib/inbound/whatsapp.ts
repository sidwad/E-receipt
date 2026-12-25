import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const GRAPH = "https://graph.facebook.com/v27.0";
export const MAX_MEDIA = 15 * 1024 * 1024;

interface Media {
  id: string;
  mime_type?: string;
  caption?: string;
  filename?: string;
}

/** One message to our number. https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/image */
export interface WhatsAppMessage {
  id: string;
  /** Sender's number without "+". Meta can leave it out for people who use a WhatsApp username. */
  from?: string;
  from_user_id?: string;
  type: string;
  image?: Media;
  document?: Media;
}

interface WhatsAppEvent {
  object?: string;
  entry?: {
    changes?: {
      field?: string;
      value?: { metadata?: { phone_number_id?: string }; messages?: WhatsAppMessage[] };
    }[];
  }[];
}

/** Meta signs the raw body: HMAC-SHA256 keyed with the app secret, hex-encoded. */
export function isValidWhatsAppRequest(appSecret: string, body: string, signature: string | null): boolean {
  if (!signature?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(body).digest();
  const given = Buffer.from(signature.slice(7), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Answer to the check Meta makes when the webhook is set up: the challenge, or null to refuse. */
export function verifyChallenge(verifyToken: string, query: URLSearchParams): string | null {
  const hash = (s: string) => createHash("sha256").update(s).digest();
  const given = query.get("hub.verify_token") ?? "";
  if (query.get("hub.mode") !== "subscribe" || !timingSafeEqual(hash(given), hash(verifyToken))) return null;
  return query.get("hub.challenge");
}

/** Messages sent to our number. Delivery updates and other numbers' messages are left out. */
export function messagesFor(event: WhatsAppEvent, phoneNumberId: string): WhatsAppMessage[] {
  if (event.object !== "whatsapp_business_account") return [];
  return (event.entry ?? [])
    .flatMap((e) => e.changes ?? [])
    .filter((c) => c.field === "messages" && c.value?.metadata?.phone_number_id === phoneNumberId)
    .flatMap((c) => c.value?.messages ?? []);
}

/** The receipt in a message: a photo, or an image or PDF sent as a file. */
export function receiptMedia(m: WhatsAppMessage): Media | null {
  const media = m.type === "image" ? m.image : m.type === "document" ? m.document : undefined;
  return media && /^(image\/|application\/pdf)/i.test(media.mime_type ?? "") ? media : null;
}

async function graph(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`${GRAPH}/${path}`, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` },
  });
  if (!res.ok) throw new Error(`WhatsApp request failed: ${res.status} ${await res.text()}`);
  return res;
}

/** Download a file, or null when it is over MAX_MEDIA. Throws if Meta can't be reached. */
export async function fetchMedia(id: string): Promise<Buffer | null> {
  const info = (await (await graph(encodeURIComponent(id))).json()) as { url: string; file_size?: number | string };
  if (Number(info.file_size ?? 0) > MAX_MEDIA) return null;
  // The link is short-lived and still needs the token.
  const res = await fetch(info.url, { headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` } });
  if (!res.ok) throw new Error(`WhatsApp media download failed: ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  return data.length > MAX_MEDIA ? null : data;
}

/** Reply to a message. Free-form replies are allowed for 24 hours after the person last wrote. */
export async function sendReply(to: string, body: string, messageId: string): Promise<void> {
  await graph(`${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID ?? "")}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      context: { message_id: messageId },
      type: "text",
      text: { body: body.slice(0, 4000) },
    }),
  });
}
