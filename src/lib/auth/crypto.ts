import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

function authSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must be set to at least 32 characters");
  return secret;
}

function deriveKey(purpose: string): Buffer {
  return Buffer.from(hkdfSync("sha256", authSecret(), "", purpose, 32));
}

/** AES-256-GCM: iv, tag and ciphertext, base64. */
export function encrypt(text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey("totp-secret"), iv);
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export function decrypt(encoded: string): string {
  const raw = Buffer.from(encoded, "base64");
  const decipher = createDecipheriv("aes-256-gcm", deriveKey("totp-secret"), raw.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}

/** Includes APP_PASSWORD, so changing the password signs every device out. */
export function hashSessionToken(token: string): string {
  return createHmac("sha256", deriveKey("session"))
    .update(`${process.env.APP_PASSWORD ?? ""}\0${token}`)
    .digest("hex");
}

export function hashRecoveryCode(code: string): string {
  return createHmac("sha256", deriveKey("recovery-code")).update(code).digest("hex");
}

export function passwordMatches(supplied: string): boolean {
  const expected = process.env.APP_PASSWORD;
  if (!expected) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(supplied), digest(expected));
}
