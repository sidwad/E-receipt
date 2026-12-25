import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Twilio request validation: HMAC-SHA1 over the full URL followed by each POST
 * parameter name and value, sorted by name, base64-encoded, keyed with the auth token.
 * https://www.twilio.com/docs/usage/security#validating-requests
 */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  return createHmac("sha1", authToken).update(Buffer.from(data, "utf8")).digest("base64");
}

export function isValidTwilioRequest(
  authToken: string,
  url: string,
  params: Record<string, string>,
  signature: string | null,
): boolean {
  if (!signature) return false;
  const expected = Buffer.from(twilioSignature(authToken, url, params));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function twiml(message: string | null): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${message ? `<Message>${esc(message.slice(0, 1500))}</Message>` : ""}</Response>`;
}

/** Media URLs from an inbound MMS, only on Twilio's API host. */
export function mediaFromParams(params: Record<string, string>): { url: string; mimeType: string }[] {
  const n = Math.min(Number(params.NumMedia || 0), 10);
  const out: { url: string; mimeType: string }[] = [];
  for (let i = 0; i < n; i++) {
    const url = params[`MediaUrl${i}`];
    const mimeType = params[`MediaContentType${i}`] || "application/octet-stream";
    if (!url) continue;
    try {
      const u = new URL(url);
      if (u.protocol === "https:" && u.hostname === "api.twilio.com") out.push({ url, mimeType });
    } catch {
      // ignore malformed URLs
    }
  }
  return out;
}

export async function fetchTwilioMedia(url: string): Promise<Buffer> {
  const sid = process.env.TWILIO_ACCOUNT_SID ?? "";
  const token = process.env.TWILIO_AUTH_TOKEN ?? "";
  const res = await fetch(url, {
    headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`Twilio media fetch failed: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 15 * 1024 * 1024) throw new Error("Media too large");
  return buf;
}

/** Send a text through Twilio's REST API (used for replies that take longer than the webhook allows). */
export async function sendSms(to: string, body: string): Promise<void> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_PHONE_NUMBER;
  if (!sid || !token || !from) throw new Error("Twilio is not configured");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: to, From: from, Body: body.slice(0, 1500) }),
  });
  if (!res.ok) throw new Error(`Twilio send failed: ${res.status} ${await res.text()}`);
}
