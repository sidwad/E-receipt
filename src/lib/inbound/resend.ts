import { createHmac, timingSafeEqual } from "node:crypto";

/** The `data` of an `email.received` event. https://resend.com/docs/webhooks/emails/received */
export interface ResendReceived {
  email_id: string;
  from?: string;
  to?: string[];
  cc?: string[];
  bcc?: string[];
  /** Addresses the mail was forwarded for, from its Received headers. */
  received_for?: string[];
  subject?: string;
}

export interface ResendEvent {
  type: string;
  data: ResendReceived;
}

export interface ResendAttachment {
  filename?: string | null;
  content_type?: string | null;
  size?: number;
  download_url: string;
}

const TOLERANCE_SECONDS = 5 * 60;

/**
 * Resend signs webhooks with Svix: HMAC-SHA256 over "id.timestamp.body", keyed with
 * the base64 part of the signing secret. The header can list several signatures.
 * https://docs.svix.com/receiving/verifying-payloads/how-manual
 */
export function isValidResendRequest(secret: string, headers: Headers, body: string, now = Date.now()): boolean {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signatures = headers.get("svix-signature");
  if (!id || !timestamp || !signatures) return false;
  if (!(Math.abs(now / 1000 - Number(timestamp)) <= TOLERANCE_SECONDS)) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  if (!key.length) return false;
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signatures.split(" ").some((s) => {
    if (!s.startsWith("v1,")) return false;
    const given = Buffer.from(s.slice(3), "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`https://api.resend.com${path}`, {
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
  });
  if (!res.ok) throw new Error(`Resend ${path} failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

/** The webhook only carries metadata; the body is fetched separately. */
export function fetchEmailBody(emailId: string) {
  // "cid" keeps inline images out of the HTML; they are listed as attachments anyway.
  return get<{ text?: string | null; html?: string | null }>(
    `/emails/receiving/${encodeURIComponent(emailId)}?html_format=cid`,
  );
}

export async function listAttachments(emailId: string): Promise<ResendAttachment[]> {
  const list = await get<{ data: ResendAttachment[] }>(
    `/emails/receiving/${encodeURIComponent(emailId)}/attachments?limit=100`,
  );
  return list.data;
}

/** Download links are pre-signed, so the API key is not sent to them. */
export async function downloadAttachment(a: ResendAttachment): Promise<Buffer> {
  const res = await fetch(a.download_url);
  if (!res.ok) throw new Error(`Resend attachment download failed: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
