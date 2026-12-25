import { downloadAttachment, fetchEmailBody, listAttachments, type ResendReceived } from "./resend";

export interface EmailContent {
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

/** "Name <a@b.com>" or "a@b.com", as a bare lowercase address. */
export function bareAddress(s: string): string {
  return (s.match(/<([^>]+)>/)?.[1] ?? s).trim().toLowerCase();
}

/** Local parts of the recipient addresses on our inbound domain. */
export function inboundAliases(e: ResendReceived, inboundDomain: string): string[] {
  const suffix = `@${inboundDomain.trim().toLowerCase()}`;
  const recipients = [e.to, e.cc, e.bcc, e.received_for].flatMap((r) => r ?? []).map(bareAddress);
  return [...new Set(recipients.filter((r) => r.endsWith(suffix)).map((r) => r.slice(0, -suffix.length)))];
}

/** Download the receipt files, or the text when there are none. Throws if Resend can't be reached. */
export async function fetchEmailContent(emailId: string): Promise<EmailContent> {
  const attachments: EmailContent["attachments"] = [];
  for (const a of await listAttachments(emailId)) {
    if (!a.content_type || !RECEIPT_TYPES.test(a.content_type) || (a.size ?? 0) > MAX_ATTACHMENT) continue;
    const data = await downloadAttachment(a);
    if (!data.length || data.length > MAX_ATTACHMENT) continue;
    attachments.push({ fileName: a.filename || "receipt", mimeType: a.content_type.toLowerCase(), data });
  }
  if (attachments.length) return { attachments, bodyText: "" };
  const { text, html } = await fetchEmailBody(emailId);
  return { attachments, bodyText: text?.trim() || (html ? htmlToText(html) : "") };
}
