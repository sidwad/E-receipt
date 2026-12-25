import { describe, expect, it } from "vitest";
import { htmlToText, inboundAliases } from "../inbound/email";
import { isValidResendRequest } from "../inbound/resend";
import { normalizePhone } from "../inbound/senders";
import { isValidTwilioRequest, mediaFromParams, twilioSignature, twiml } from "../inbound/twilio";

describe("resend", () => {
  // Example from https://docs.svix.com/receiving/verifying-payloads/how-manual
  const secret = "whsec_plJ3nmyCDGBKInavdOK15jsl";
  const body = '{"event_type":"ping","data":{"success":true}}';
  const at = 1731705121_000;
  const signed = (signature: string) =>
    new Headers({ "svix-id": "msg_loFOjxBNrRLzqYUf", "svix-timestamp": "1731705121", "svix-signature": signature });
  const good = signed("v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=");

  it("validates signatures", () => {
    expect(isValidResendRequest(secret, good, body, at)).toBe(true);
    expect(isValidResendRequest(secret, signed(`v1,AAAA ${good.get("svix-signature")}`), body, at)).toBe(true);
    expect(isValidResendRequest(secret, good, body + " ", at)).toBe(false);
    expect(isValidResendRequest("whsec_AAAA", good, body, at)).toBe(false);
    expect(isValidResendRequest(secret, new Headers(), body, at)).toBe(false);
  });
  it("rejects old requests", () => {
    expect(isValidResendRequest(secret, good, body, at + 6 * 60_000)).toBe(false);
  });
  it("finds our aliases wherever the address appears", () => {
    const e = {
      email_id: "1",
      to: ["Acme <ACME.a1b2c3@abc.resend.app>", "someone@else.com"],
      cc: ["acme.a1b2c3@abc.resend.app"],
      received_for: ["beta.d4e5f6@abc.resend.app", "x@notabc.resend.app"],
    };
    expect(inboundAliases(e, "abc.resend.app")).toEqual(["acme.a1b2c3", "beta.d4e5f6"]);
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
