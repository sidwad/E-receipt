import http from "node:http";
import type { AddressInfo } from "node:net";
import Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ClaudeExtractor } from "../extract";

let server: http.Server;
let baseURL: string;
let lastRequest: Record<string, unknown> = {};

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      lastRequest = JSON.parse(body);
      const fields = {
        is_receipt: true,
        merchant: "Shell",
        date: "2026-03-14",
        total: 52.1,
        tax: 3.12,
        payment_last4: "**** 4242",
        category: "Auto: Fuel",
        confidence_merchant: 0.99,
        confidence_date: 0.9,
        confidence_total: 0.8,
        notes: null,
      };
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: "msg_1",
          type: "message",
          role: "assistant",
          model: "claude-opus-5-5",
          content: [{ type: "text", text: JSON.stringify(fields) }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
      );
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

it("sends the image with a JSON schema and maps the fields", async () => {
  const ex = new ClaudeExtractor(new Anthropic({ apiKey: "test", baseURL, maxRetries: 0 }));
  const r = await ex.extract(
    { kind: "image", data: Buffer.from("img"), mimeType: "image/jpeg" },
    { categories: ["Auto: Fuel", "Meals (business)"], today: "2026-12-01" },
  );
  expect(r).toMatchObject({ merchant: "Shell", date: "2026-03-14", totalCents: 5210, taxCents: 312, paymentLast4: "4242", category: "Auto: Fuel", confidence: 0.8 });
  const req = lastRequest as { output_config: { format: { type: string } }; messages: { content: { type: string }[] }[] };
  expect(req.output_config.format.type).toBe("json_schema");
  expect(req.messages[0].content[0].type).toBe("image");
});
