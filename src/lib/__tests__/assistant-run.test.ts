import http from "node:http";
import type { AddressInfo } from "node:net";
import Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createLocalDb, type Db } from "@/db/client";
import { runAssistant } from "../assistant";
import { createCompany } from "../companies";
import { createExpense } from "../expenses";
import { ensureUser } from "../users";

// A stand-in for the Messages API: first asks for a tool, then answers with text.
const requests: Record<string, unknown>[] = [];
let server: http.Server;
let baseURL: string;

function message(content: unknown[], stop_reason: string) {
  return {
    id: `msg_${requests.length}`,
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content,
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
  };
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const parsed = JSON.parse(body);
      requests.push(parsed);
      const reply =
        requests.length === 1
          ? message([{ type: "tool_use", id: "toolu_1", name: "summarize", input: { company: "Acme", year: 2026, by: "category" } }], "tool_use")
          : message([{ type: "text", text: "Acme spent $52.10 in 2026." }], "end_turn");
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(reply));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => server.close());

it("runs a tool loop and stores the conversation", async () => {
  const db: Db = await createLocalDb();
  const user = await ensureUser(db, { name: "Owner", email: "owner@example.com" });
  const acme = await createCompany(db, user.id, { name: "Acme", entityType: "sole_prop" });
  await createExpense(db, user.id, { companyId: acme.id, date: "2026-03-14", merchant: "Shell", amountCents: 5210 });

  const client = new Anthropic({ apiKey: "test", baseURL, maxRetries: 0 });
  const reply = await runAssistant(db, user.id, "How much did Acme spend?", "sms", { client, today: "2026-12-01" });

  expect(reply.text).toBe("Acme spent $52.10 in 2026.");
  expect(requests).toHaveLength(2);
  const first = requests[0] as { model: string; fallbacks: unknown; tools: { name: string }[]; system: string };
  expect(first.model).toBe("claude-opus-5-5");
  expect(first.fallbacks).toBe("default");
  expect(first.tools.map((t) => t.name)).toContain("confirm_change");
  expect(first.system).toContain("text message");
  // The tool ran against the database and its result went back to the model.
  const second = JSON.stringify(requests[1]);
  expect(second).toContain("Acme 2026: spent $52.10");

  const stored = await db.query.chatMessages.findMany();
  expect(stored.filter((m) => m.role === "user" || m.role === "assistant").map((m) => m.role)).toEqual(["user", "assistant"]);
});
