/**
 * Postmark inbound webhook payload (the fields we use).
 * https://postmarkapp.com/developer/webhooks/inbound-webhook
 */
export interface PostmarkInbound {
  FromFull?: { Email?: string };
  From?: string;
  ToFull?: { Email?: string }[];
  OriginalRecipient?: string;
  Subject?: string;
  TextBody?: string;
  HtmlBody?: string;
  Attachments?: { Name?: string; Content?: string; ContentType?: string; ContentLength?: number }[];
}

export interface ParsedEmail {
  from: string;
  /** Local parts of recipient addresses on our inbound domain. */
  aliases: string[];
  subject: string;
  bodyText: string;
  attachments: { fileName: string; mimeType: string; data: Buffer }[];
}

const RECEIPT_TYPES = /^(image\/(jpeg|png|gif|webp|heic)|application\/pdf)$/i;
const MAX_ATTACHMENT = 15 * 1024 * 1024;

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, "\t")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

export function parsePostmark(p: PostmarkInbound, inboundDomain: string): ParsedEmail {
  const domain = inboundDomain.toLowerCase();
  const recipients = [...(p.ToFull ?? []).map((t) => t.Email ?? ""), p.OriginalRecipient ?? ""];
  const aliases = [
    ...new Set(
      recipients
        .map((r) => r.trim().toLowerCase())
        .filter((r) => r.endsWith(`@${domain}`))
        .map((r) => r.slice(0, -(domain.length + 1))),
    ),
  ];
  const attachments = (p.Attachments ?? [])
    .filter((a) => a.Content && a.ContentType && RECEIPT_TYPES.test(a.ContentType))
    .map((a) => ({ fileName: a.Name || "receipt", mimeType: a.ContentType!.toLowerCase(), data: Buffer.from(a.Content!, "base64") }))
    .filter((a) => a.data.length > 0 && a.data.length <= MAX_ATTACHMENT);
  const bodyText = p.TextBody?.trim() || (p.HtmlBody ? htmlToText(p.HtmlBody) : "");
  return {
    from: (p.FromFull?.Email || p.From || "").trim().toLowerCase(),
    aliases,
    subject: p.Subject ?? "",
    bodyText,
    attachments,
  };
}
