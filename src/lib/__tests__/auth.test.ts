import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createLocalDb, type Db } from "@/db/client";
import { recoveryCodes, users, type User } from "@/db/schema";
import { decrypt, encrypt } from "../auth/crypto";
import {
  confirmSetup,
  countRecoveryCodes,
  findSession,
  pendingSecret,
  regenerateRecoveryCodes,
  signInWithPassword,
  signOut,
  startReplacingAuthenticator,
  verifySignIn,
} from "../auth/service";
import { base32Decode, base32Encode, matchTotp, totpCode, totpStep } from "../auth/totp";
import { ensureUser } from "../users";

describe("totp", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"));

  it("matches the RFC 6238 test vectors", () => {
    for (const [seconds, code] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [20000000000, "353130"]] as const) {
      expect(totpCode(secret, totpStep(new Date(seconds * 1000)))).toBe(code);
    }
  });
  it("round-trips base32", () => {
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(secret).toString()).toBe("12345678901234567890");
  });
  it("allows one step of drift and no more", () => {
    const code = totpCode(secret, 100);
    expect(matchTotp(secret, code, new Date(101 * 30_000))).toBe(100);
    expect(matchTotp(secret, code, new Date(99 * 30_000))).toBe(100);
    expect(matchTotp(secret, code, new Date(102 * 30_000))).toBeNull();
  });
});

describe("two-step sign-in", () => {
  const PASSWORD = "correct horse";
  const start = new Date("2026-12-25T12:00:00Z");
  const at = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
  let db: Db;
  let user: User;

  beforeEach(async () => {
    vi.stubEnv("APP_PASSWORD", PASSWORD);
    vi.stubEnv("AUTH_SECRET", "x".repeat(32));
    db = await createLocalDb();
    user = await ensureUser(db, { name: "Owner", email: "owner@example.com" });
  });

  const signIn = (now = start, password = PASSWORD) => signInWithPassword(db, user, password, "1.2.3.4", now);
  const load = async (token: string, now = start) => {
    const found = await findSession(db, token, now);
    if (!found) throw new Error("no session");
    return found;
  };
  async function enroll() {
    const { token } = await signIn();
    const current = await load(token);
    const secret = pendingSecret(current.session)!;
    const result = await confirmSetup(db, current, totpCode(secret, totpStep(start)), start);
    return { ...result, secret, setupToken: token };
  }
  const codeAt = (secret: string, now: Date) => totpCode(secret, totpStep(now));

  it("enrolls on first sign-in, then asks for a code", async () => {
    const first = await enroll();
    expect(first.recoveryCodes).toHaveLength(10);
    expect((await load(first.token)).session.stage).toBe("full");
    expect(await findSession(db, first.setupToken, start)).toBeNull();

    const { token, stage } = await signIn(at(5));
    expect(stage).toBe("verify");
    const current = await load(token, at(5));
    expect(pendingSecret(current.session)).toBeNull();
    const done = await verifySignIn(db, current, codeAt(first.secret, at(5)), at(5));
    expect((await load(done.token, at(5))).session.stage).toBe("full");
    expect(await findSession(db, token, at(5))).toBeNull();
  });

  it("stores the secret encrypted", async () => {
    const { secret } = await enroll();
    const row = await db.query.users.findFirst({ where: eq(users.id, user.id) });
    expect(row!.totpSecret).not.toContain(secret);
    expect(decrypt(row!.totpSecret!)).toBe(secret);
    expect(encrypt("a")).not.toBe(encrypt("a"));
  });

  it("does not enroll with a wrong code", async () => {
    const current = await load((await signIn()).token);
    const wrong = codeAt(pendingSecret(current.session)!, at(60));
    await expect(confirmSetup(db, current, wrong, start)).rejects.toThrow("isn't right");
  });

  it("drops a setup that was open when another one finished", async () => {
    const other = await load((await signIn()).token);
    await enroll();
    const code = codeAt(pendingSecret(other.session)!, start);
    await expect(confirmSetup(db, other, code, start)).rejects.toThrow("expired");
  });

  it("refuses a code that was already used", async () => {
    const { secret } = await enroll();
    const code = codeAt(secret, at(5));
    const a = await load((await signIn(at(5))).token, at(5));
    const b = await load((await signIn(at(5))).token, at(5));
    await verifySignIn(db, a, code, at(5));
    await expect(verifySignIn(db, b, code, at(5))).rejects.toThrow("already used");
  });

  it("accepts each recovery code once, in any format", async () => {
    const { recoveryCodes: codes } = await enroll();
    const a = await load((await signIn()).token);
    expect((await verifySignIn(db, a, ` ${codes[0].toLowerCase().replace("-", " ")}`, start)).method).toBe("recovery");
    expect(await countRecoveryCodes(db, user.id)).toBe(9);
    const b = await load((await signIn()).token);
    await expect(verifySignIn(db, b, codes[0], start)).rejects.toThrow("isn't right");
    const stored = await db.select().from(recoveryCodes);
    expect(stored.some((r) => codes.includes(r.codeHash))).toBe(false);
  });

  it("limits code guesses across sessions, then lets go after 15 minutes", async () => {
    const { secret } = await enroll();
    for (let i = 0; i < 5; i++) {
      const s = await load((await signIn(at(5))).token, at(5));
      await expect(verifySignIn(db, s, "WRONG", at(5))).rejects.toThrow("isn't right");
    }
    const s = await load((await signIn(at(5))).token, at(5));
    await expect(verifySignIn(db, s, codeAt(secret, at(5)), at(5))).rejects.toThrow("Too many attempts");
    const later = await load((await signIn(at(21))).token, at(21));
    await expect(verifySignIn(db, later, codeAt(secret, at(21)), at(21))).resolves.toBeTruthy();
  });

  it("limits password guesses per address", async () => {
    for (let i = 0; i < 10; i++) await expect(signIn(start, "nope")).rejects.toThrow("password isn't right");
    await expect(signIn()).rejects.toThrow("Too many attempts");
    await expect(signInWithPassword(db, user, PASSWORD, "5.6.7.8", start)).resolves.toBeTruthy();
  });

  it("expires sessions, and ends them when the password changes", async () => {
    const { token } = await enroll();
    expect(await findSession(db, token, at(29 * 24 * 60))).not.toBeNull();
    expect(await findSession(db, token, at(31 * 24 * 60))).toBeNull();
    vi.stubEnv("APP_PASSWORD", "changed");
    expect(await findSession(db, token, start)).toBeNull();
  });

  it("moves to a new authenticator, keeping the old one until confirmed", async () => {
    const first = await enroll();
    const setupToken = await startReplacingAuthenticator(db, await load(first.token), codeAt(first.secret, at(5)), at(5));
    const setup = await load(setupToken, at(5));
    expect(setup.session.stage).toBe("setup");
    expect(decrypt(setup.user.totpSecret!)).toBe(first.secret);

    const newSecret = pendingSecret(setup.session)!;
    const done = await confirmSetup(db, setup, codeAt(newSecret, at(6)), at(6));
    const s = await load((await signIn(at(10))).token, at(10));
    await expect(verifySignIn(db, s, codeAt(first.secret, at(10)), at(10))).rejects.toThrow("isn't right");
    await expect(verifySignIn(db, s, first.recoveryCodes[0], at(10))).rejects.toThrow("isn't right");
    await expect(verifySignIn(db, s, done.recoveryCodes[0], at(10))).resolves.toBeTruthy();
  });

  it("replaces recovery codes and signs out everywhere", async () => {
    const first = await enroll();
    const current = await load(first.token);
    const fresh = await regenerateRecoveryCodes(db, current.user, first.recoveryCodes[0], start);
    expect(fresh).toHaveLength(10);
    expect(await countRecoveryCodes(db, user.id)).toBe(10);
    await signOut(db, current.session, true);
    expect(await findSession(db, first.token, start)).toBeNull();
  });
});
