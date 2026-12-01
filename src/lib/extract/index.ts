import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import * as z from "zod/v4";

/** What we pull out of a receipt. Amounts in cents; null when not found. */
export interface ExtractedReceipt {
  isReceipt: boolean;
  merchant: string | null;
  date: string | null;
  totalCents: number | null;
  taxCents: number | null;
  paymentLast4: string | null;
  /** One of the category names we offered, or null. */
  category: string | null;
  /** 0-1, the weakest of merchant/date/total confidence. */
  confidence: number;
  notes: string | null;
}

export type ReceiptInput =
  | { kind: "image"; data: Buffer; mimeType: string }
  | { kind: "pdf"; data: Buffer }
  | { kind: "text"; text: string };

export interface ReceiptExtractor {
  extract(input: ReceiptInput, ctx: { categories: string[]; today: string }): Promise<ExtractedReceipt>;
}

const SUPPORTED_IMAGES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

export function toReceiptInput(data: Buffer, mimeType: string): ReceiptInput | null {
  const type = mimeType.toLowerCase().split(";")[0].trim();
  if (SUPPORTED_IMAGES.has(type)) return { kind: "image", data, mimeType: type };
  if (type === "application/pdf") return { kind: "pdf", data };
  if (type.startsWith("text/")) return { kind: "text", text: data.toString("utf8") };
  return null;
}

const Fields = z.object({
  is_receipt: z.boolean().describe("False if this is not a purchase receipt or invoice (e.g. a newsletter)."),
  merchant: z.string().nullable().describe("Business name as a person would say it, e.g. 'Shell', not 'SHELL OIL 57442'."),
  date: z.string().nullable().describe("Purchase date as YYYY-MM-DD."),
  total: z.number().nullable().describe("Final amount charged in USD, after tax and tip."),
  tax: z.number().nullable().describe("Sales tax in USD, if shown."),
  payment_last4: z.string().nullable().describe("Last 4 digits of the card, if shown. Never more than 4 digits."),
  category: z.string().nullable().describe("The best matching category from the provided list, exactly as written, or null."),
  confidence_merchant: z.number().describe("0 to 1"),
  confidence_date: z.number().describe("0 to 1"),
  confidence_total: z.number().describe("0 to 1"),
  notes: z.string().nullable().describe("Anything the owner should check, in one short sentence."),
});

const SYSTEM = `You read purchase receipts and invoices for a small-business owner's US tax records.
Extract the fields exactly as printed. Do not guess: use null when a field is missing or unreadable, and lower the confidence when a value is hard to read.
The total is the amount actually charged, including tax and tip. Ignore subtotals, "you saved" lines and loyalty balances.
Pick the category from the provided list only.`;

function toCents(n: number | null): number | null {
  return n == null || !Number.isFinite(n) ? null : Math.round(n * 100);
}

export class ClaudeExtractor implements ReceiptExtractor {
  private client: Anthropic;
  constructor(client?: Anthropic, private model = process.env.EXTRACT_MODEL || "claude-opus-5-5") {
    this.client = client ?? new Anthropic();
  }

  async extract(input: ReceiptInput, ctx: { categories: string[]; today: string }): Promise<ExtractedReceipt> {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (input.kind === "image") {
      content.push({
        type: "image",
        source: { type: "base64", media_type: input.mimeType as "image/jpeg", data: input.data.toString("base64") },
      });
    } else if (input.kind === "pdf") {
      content.push({
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: input.data.toString("base64") },
      });
    } else {
      content.push({ type: "text", text: `<receipt_text>\n${input.text.slice(0, 50_000)}\n</receipt_text>` });
    }
    content.push({
      type: "text",
      text: `Today is ${ctx.today}.\nCategories:\n${ctx.categories.map((c) => `- ${c}`).join("\n")}\n\nExtract the receipt fields.`,
    });

    const response = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: "low", format: betaZodOutputFormat(Fields) },
      messages: [{ role: "user", content }],
    });

    const f = response.parsed_output;
    if (response.stop_reason === "refusal" || !f) {
      return emptyResult("Could not read this receipt automatically.");
    }
    const date = f.date && /^\d{4}-\d{2}-\d{2}$/.test(f.date) ? f.date : null;
    const category = f.category && ctx.categories.includes(f.category) ? f.category : null;
    const last4 = f.payment_last4?.replace(/\D/g, "").slice(-4) || null;
    return {
      isReceipt: f.is_receipt,
      merchant: f.merchant?.trim() || null,
      date,
      totalCents: toCents(f.total),
      taxCents: toCents(f.tax),
      paymentLast4: last4,
      category,
      confidence: Math.min(f.confidence_merchant, f.confidence_date, f.confidence_total),
      notes: f.notes,
    };
  }
}

export function emptyResult(notes: string): ExtractedReceipt {
  return {
    isReceipt: true,
    merchant: null,
    date: null,
    totalCents: null,
    taxCents: null,
    paymentLast4: null,
    category: null,
    confidence: 0,
    notes,
  };
}

/** Used when no API key is configured: everything goes to the review queue. */
export class ManualExtractor implements ReceiptExtractor {
  async extract(): Promise<ExtractedReceipt> {
    return emptyResult("Automatic reading is off (no ANTHROPIC_API_KEY). Please fill in the details.");
  }
}

let extractor: ReceiptExtractor | undefined;
export function getExtractor(): ReceiptExtractor {
  extractor ??= process.env.ANTHROPIC_API_KEY ? new ClaudeExtractor() : new ManualExtractor();
  return extractor;
}
export function setExtractor(e: ReceiptExtractor | undefined) {
  extractor = e;
}
