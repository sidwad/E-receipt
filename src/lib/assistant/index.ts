import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import * as z from "zod/v4";
import type { Db } from "@/db/client";
import { chatMessages } from "@/db/schema";
import { listCompanies } from "../companies";
import { AssistantActions, recentHistory } from "./tools";

export type Channel = "app" | "sms";

const MODEL = process.env.ASSISTANT_MODEL || "claude-opus-5-5";

function systemPrompt(today: string, channel: Channel, companies: string): string {
  return `You are the assistant inside a small-business owner's expense tracker. You answer questions about their expenses and keep their records tidy for US taxes, across several companies.

Today is ${today}. The owner's companies:
${companies}

How to work:
- Look things up with the tools before answering; never invent amounts, dates or expenses. Quote dollar amounts as the tools give them.
- When the owner asks to add an expense ("lunch with a client 42.50 #acme"), add it with add_expense. Use today's date unless they give one. If the company is unclear and they have more than one, ask which.
- To change or delete an existing expense: find it, call propose_change, then ask the owner to confirm in one short question. Only call confirm_change after the owner replies yes in a later message. Never confirm on their behalf.
- If the owner says undo, call undo_last.
- You organize records; you do not give tax advice. For questions like "can I deduct this", say what the app records and suggest checking with their accountant.
- Stay on the owner's expenses and the app; politely decline unrelated requests.
${channel === "sms" ? "- You are replying by text message: plain text only, no markdown, at most 3 short sentences." : "- Keep answers short and plain. Use a short list only for several items."}`;
}

export interface AssistantReply {
  text: string;
}

/** Run one assistant turn for a user message, saving both sides of the conversation. */
export async function runAssistant(
  db: Db,
  userId: string,
  message: string,
  channel: Channel,
  opts: { client?: Anthropic; baseUrl?: string; today?: string } = {},
): Promise<AssistantReply> {
  const client = opts.client ?? new Anthropic();
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const history = await recentHistory(db, userId);
  const [userRow] = await db
    .insert(chatMessages)
    .values({ userId, channel, role: "user", content: message.slice(0, 4000) })
    .returning();

  const actions = new AssistantActions(db, userId, userRow.createdAt, opts.baseUrl ?? process.env.PUBLIC_BASE_URL ?? "");
  const run = async <T>(fn: () => Promise<T>): Promise<T | string> => {
    try {
      return await fn();
    } catch (e) {
      return `Error: ${(e as Error).message}`;
    }
  };

  const optStr = z.string().nullable().optional();
  const tools = [
    betaZodTool({
      name: "list_companies",
      description: "List the owner's companies with their #codes and tax forms.",
      inputSchema: z.object({}),
      run: () => run(() => actions.listCompanies()),
    }),
    betaZodTool({
      name: "search_expenses",
      description: "Find expenses. Returns id, date, merchant, amount, category, company. Newest first.",
      inputSchema: z.object({
        company: optStr.describe("Company name or #code"),
        text: optStr.describe("Part of the merchant name"),
        category: optStr,
        from: optStr.describe("YYYY-MM-DD inclusive"),
        to: optStr.describe("YYYY-MM-DD inclusive"),
        limit: z.number().int().nullable().optional(),
      }),
      run: (q) => run(() => actions.searchExpenses(q)),
    }),
    betaZodTool({
      name: "summarize",
      description: "Totals for a tax year for one company or all, broken down by category, tax_line, month or merchant.",
      inputSchema: z.object({
        company: optStr,
        year: z.number().int(),
        by: z.enum(["category", "tax_line", "month", "merchant"]),
      }),
      run: (q) => run(() => actions.summarize(q)),
    }),
    betaZodTool({
      name: "review_queue",
      description: "Receipts that need the owner's attention (unreadable, unclear company, possible duplicates).",
      inputSchema: z.object({}),
      run: () => run(() => actions.reviewItems()),
    }),
    betaZodTool({
      name: "add_expense",
      description: "Add a new expense with no receipt, when the owner asks.",
      inputSchema: z.object({
        company: z.string().describe("Company name or #code"),
        date: z.string().describe("YYYY-MM-DD"),
        merchant: z.string(),
        amount_cents: z.number().int().positive().describe("Amount in cents, e.g. 4250 for $42.50"),
        category: optStr,
        note: optStr,
      }),
      run: (q) => run(() => actions.addExpense(q)),
    }),
    betaZodTool({
      name: "propose_change",
      description: "Propose changing or deleting an existing expense. Does not apply it; the owner must confirm in a later message.",
      inputSchema: z.object({
        expense_id: z.string(),
        delete: z.boolean().nullable().optional(),
        company: optStr,
        category: optStr,
        date: optStr,
        merchant: optStr,
        amount_cents: z.number().int().positive().nullable().optional(),
        note: optStr,
      }),
      run: (q) => run(() => actions.proposeChange(q)),
    }),
    betaZodTool({
      name: "confirm_change",
      description: "Apply a change proposed earlier, only after the owner said yes in their latest message.",
      inputSchema: z.object({ change_id: z.string() }),
      run: (q) => run(() => actions.confirmChange(q.change_id)),
    }),
    betaZodTool({
      name: "undo_last",
      description: "Undo the most recent change made through the assistant.",
      inputSchema: z.object({}),
      run: () => run(() => actions.undoLast()),
    }),
    betaZodTool({
      name: "report_link",
      description: "Link to download a company's annual report (pdf, csv or zip), or all companies (zip) when company is omitted.",
      inputSchema: z.object({ company: optStr, year: z.number().int(), format: z.enum(["zip", "pdf", "csv"]) }),
      run: (q) => run(() => actions.reportLink(q)),
    }),
  ];

  const companies = (await listCompanies(db, userId)).map((c) => `- ${c.name} (#${c.shortCode})`).join("\n") || "- none yet";
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...history.map((h) => ({ role: h.role as "user" | "assistant", content: h.content })),
    { role: "user", content: message },
  ];
  // The API needs the conversation to start with a user turn.
  while (messages.length && messages[0].role !== "user") messages.shift();

  let text: string;
  try {
    const final = await client.beta.messages.toolRunner({
      model: MODEL,
      max_tokens: 4000,
      max_iterations: 8,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: systemPrompt(today, channel, companies),
      tools,
      messages,
    });
    text =
      final.stop_reason === "refusal"
        ? "Sorry, I can't help with that one."
        : final.content
            .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
            .map((b) => b.text)
            .join("\n")
            .trim() || "Done.";
  } catch (e) {
    console.error("assistant failed", e);
    text = "Sorry, something went wrong on my side. Please try again in a minute.";
  }
  await db.insert(chatMessages).values({ userId, channel, role: "assistant", content: text });
  return { text };
}
