import { describe, expect, it } from "vitest";
import { htmlToText, parsePostmark } from "../inbound/email";
import { normalizePhone } from "../inbound/senders";
import { isValidTwilioRequest, mediaFromParams, twilioSignature, twiml } from "../inbound/twilio";

describe("postmark parsing", () => {
  it("finds our aliases and receipt attachments", () => {
    const parsed = parsePostmark(
      {
        FromFull: { Email: "Owner@Example.com" },
        ToFull: [{ Email: "acme.a1b2c3@receipts.example.com" }, { Email: "someone@else.com" }],
        Subject: "Fwd: Your receipt",
        TextBody: "",
        HtmlBody: "<p>Total&nbsp;<b>$84.12</b></p><script>x()</script>",
        Attachments: [
          { Name: "r.pdf", ContentType: "application/pdf", Content: Buffer.from("%PDF").toString("base64") },
          { Name: "logo.svg", ContentType: "image/svg+xml", Content: "AAAA" },
        ],
      },
      "receipts.example.com",
    );
    expect(parsed.from).toBe("owner@example.com");
    expect(parsed.aliases).toEqual(["acme.a1b2c3"]);
    expect(parsed.attachments.map((a) => a.fileName)).toEqual(["r.pdf"]);
    expect(parsed.bodyText).toBe("Total $84.12");
  });

  it("turns tables into readable text", () => {
    expect(htmlToText("<table><tr><td>Tax</td><td>1.00</td></tr></table>")).toContain("Tax 1.00");
  });
});

describe("twilio", () => {
  const params = { From: "+15551234567", Body: "#acme", NumMedia: "1", MediaUrl0: "https://api.twilio.com/2010/Media/ME1", MediaContentType0: "image/jpeg" };
  it("validates signatures", () => {
    const sig = twilioSignature("secret", "https://app.example.com/api/inbound/sms", params);
    expect(isValidTwilioRequest("secret", "https://app.example.com/api/inbound/sms", params, sig)).toBe(true);
    expect(isValidTwilioRequest("secret", "https://app.example.com/api/inbound/sms", { ...params, Body: "x" }, sig)).toBe(false);
    expect(isValidTwilioRequest("secret", "https://app.example.com/api/inbound/sms", params, null)).toBe(false);
  });
  it("only fetches media from Twilio", () => {
    expect(mediaFromParams(params)).toHaveLength(1);
    expect(mediaFromParams({ ...params, MediaUrl0: "https://evil.example.com/x" })).toHaveLength(0);
  });
  it("escapes replies", () => {
    expect(twiml("a < b & c")).toContain("<Message>a &lt; b &amp; c</Message>");
  });
  it("normalizes US phone numbers", () => {
    expect(normalizePhone("(555) 123-4567")).toBe("+15551234567");
    expect(normalizePhone("+1 555 123 4567")).toBe("+15551234567");
  });
});
