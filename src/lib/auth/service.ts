import { randomBytes } from "node:crypto";
import { and, count, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { authAttempts, recoveryCodes, sessions, users, type Session, type User } from "@/db/schema";
import { decrypt, encrypt, hashRecoveryCode, hashSessionToken, passwordMatches } from "./crypto";
import { base32Encode, matchTotp, newTotpSecret } from "./totp";

const MINUTE = 60_000;
export const SESSION_DAYS = 30;
const ATTEMPT_WINDOW = 15 * MINUTE;
const MAX_PASSWORD_ATTEMPTS = 10;
const MAX_CODE_ATTEMPTS = 5;
const RECOVERY_CODE_COUNT = 10;

const LIFETIME = {
  verify: 10 * MINUTE,
  setup: 15 * MINUTE,
  full: SESSION_DAYS * 24 * 60 * MINUTE,
} as const;

/** A problem to show to the person signing in. */
export class AuthError extends Error {}

type Tx = Pick<Db, "insert" | "update" | "delete" | "select">;

async function insertSession(db: Tx, userId: string, stage: Session["stage"], now: Date): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.insert(sessions).values({
    tokenHash: hashSessionToken(token),
    userId,
    stage,
    pendingTotpSecret: stage === "setup" ? encrypt(newTotpSecret()) : null,
    expiresAt: new Date(now.getTime() + LIFETIME[stage]),
  });
  return token;
}

export async function findSession(db: Db, token: string, now = new Date()): Promise<{ session: Session; user: User } | null> {
  const [row] = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, hashSessionToken(token)), gt(sessions.expiresAt, now)));
  return row ?? null;
}

/** Count an attempt before checking it, so parallel guesses can't slip past the limit. */
async function countAttempt(db: Db, key: string, max: number, now: Date): Promise<void> {
  const resetAt = new Date(now.getTime() + ATTEMPT_WINDOW);
  const expired = lt(authAttempts.resetAt, now);
  const [row] = await db
    .insert(authAttempts)
    .values({ key, attempts: 1, resetAt })
    .onConflictDoUpdate({
      target: authAttempts.key,
      set: {
        attempts: sql`case when ${expired} then 1 else ${authAttempts.attempts} + 1 end`,
        resetAt: sql`case when ${expired} then excluded.reset_at else ${authAttempts.resetAt} end`,
      },
    })
    .returning();
  if (row.attempts > max) {
    const minutes = Math.max(1, Math.ceil((row.resetAt.getTime() - now.getTime()) / MINUTE));
    throw new AuthError(`Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`);
  }
}

async function clearAttempts(db: Db, key: string): Promise<void> {
  await db.delete(authAttempts).where(eq(authAttempts.key, key));
}

/** Step one. The returned session can only verify a code, or set up MFA if there is none yet. */
export async function signInWithPassword(
  db: Db,
  user: User,
  password: string,
  clientIp: string,
  now = new Date(),
): Promise<{ token: string; stage: "verify" | "setup" }> {
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.delete(authAttempts).where(lt(authAttempts.resetAt, now));
  const key = `password:${clientIp}`;
  await countAttempt(db, key, MAX_PASSWORD_ATTEMPTS, now);
  if (!passwordMatches(password)) throw new AuthError("That password isn't right.");
  await clearAttempts(db, key);
  return db.transaction(async (tx) => {
    // Lock against a setup finishing right now, so MFA that is on can't be enrolled over.
    const [fresh] = await tx.select({ totpSecret: users.totpSecret }).from(users).where(eq(users.id, user.id)).for("update");
    const stage = fresh.totpSecret ? "verify" : "setup";
    return { token: await insertSession(tx, user.id, stage, now), stage };
  });
}

/** Check an authenticator code or a recovery code, and use it up. */
export async function consumeSecondFactor(db: Db, user: User, input: string, now = new Date()): Promise<"totp" | "recovery"> {
  if (!user.totpSecret) throw new AuthError("Two-step sign-in isn't set up yet.");
  const key = `code:${user.id}`;
  await countAttempt(db, key, MAX_CODE_ATTEMPTS, now);
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, "");

  const step = matchTotp(decrypt(user.totpSecret), code, now);
  if (step !== null) {
    const accepted = await db
      .update(users)
      .set({ totpLastStep: step })
      .where(
        and(
          eq(users.id, user.id),
          eq(users.totpSecret, user.totpSecret),
          or(isNull(users.totpLastStep), lt(users.totpLastStep, step)),
        ),
      )
      .returning({ id: users.id });
    if (accepted.length) {
      await clearAttempts(db, key);
      return "totp";
    }
    throw new AuthError("That code was already used. Wait for the next one.");
  }

  const used = await db
    .delete(recoveryCodes)
    .where(and(eq(recoveryCodes.userId, user.id), eq(recoveryCodes.codeHash, hashRecoveryCode(code))))
    .returning({ userId: recoveryCodes.userId });
  if (used.length) {
    await clearAttempts(db, key);
    return "recovery";
  }
  throw new AuthError("That code isn't right.");
}

/** Swap a session for one at another stage. The old token stops working. */
async function replaceSession(db: Db, session: Session, stage: Session["stage"], now: Date): Promise<string> {
  return db.transaction(async (tx) => {
    const removed = await tx
      .delete(sessions)
      .where(eq(sessions.tokenHash, session.tokenHash))
      .returning({ userId: sessions.userId });
    if (!removed.length) throw new AuthError("Your sign-in expired. Start again.");
    return insertSession(tx, session.userId, stage, now);
  });
}

/** Step two of signing in. */
export async function verifySignIn(
  db: Db,
  { session, user }: { session: Session; user: User },
  code: string,
  now = new Date(),
): Promise<{ token: string; method: "totp" | "recovery" }> {
  if (session.stage !== "verify") throw new AuthError("Your sign-in expired. Start again.");
  const method = await consumeSecondFactor(db, user, code, now);
  return { token: await replaceSession(db, session, "full", now), method };
}

/** Move a signed-in session to setup, to enroll another authenticator. The current one works until that is confirmed. */
export async function startReplacingAuthenticator(
  db: Db,
  { session, user }: { session: Session; user: User },
  code: string,
  now = new Date(),
): Promise<string> {
  if (session.stage !== "full") throw new AuthError("Sign in first.");
  await consumeSecondFactor(db, user, code, now);
  return replaceSession(db, session, "setup", now);
}

async function writeRecoveryCodes(tx: Tx, userId: string): Promise<string[]> {
  // 10 base32 characters (50 random bits), shown as XXXXX-XXXXX.
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => base32Encode(randomBytes(7)).slice(0, 10));
  await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
  await tx.insert(recoveryCodes).values(codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })));
  return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
}

export function pendingSecret(session: Session): string | null {
  return session.stage === "setup" && session.pendingTotpSecret ? decrypt(session.pendingTotpSecret) : null;
}

/** Turn on the new authenticator once it produces a valid code. Signs out every other device. */
export async function confirmSetup(
  db: Db,
  { session, user }: { session: Session; user: User },
  code: string,
  now = new Date(),
): Promise<{ token: string; recoveryCodes: string[] }> {
  const secret = pendingSecret(session);
  if (!secret) throw new AuthError("Your sign-in expired. Start again.");
  const step = matchTotp(secret, code.replace(/\s/g, ""), now);
  if (step === null) throw new AuthError("That code isn't right. Check that your phone's clock is set automatically.");
  return db.transaction(async (tx) => {
    // The user row lock makes setups run one at a time; the loser finds its session gone.
    await tx.update(users).set({ totpSecret: session.pendingTotpSecret, totpLastStep: step }).where(eq(users.id, user.id));
    const removed = await tx.delete(sessions).where(eq(sessions.userId, user.id)).returning({ hash: sessions.tokenHash });
    if (!removed.some((r) => r.hash === session.tokenHash)) throw new AuthError("Your sign-in expired. Start again.");
    const codes = await writeRecoveryCodes(tx, user.id);
    return { token: await insertSession(tx, user.id, "full", now), recoveryCodes: codes };
  });
}

export async function regenerateRecoveryCodes(db: Db, user: User, code: string, now = new Date()): Promise<string[]> {
  await consumeSecondFactor(db, user, code, now);
  return db.transaction((tx) => writeRecoveryCodes(tx, user.id));
}

export async function countRecoveryCodes(db: Db, userId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(recoveryCodes).where(eq(recoveryCodes.userId, userId));
  return row.n;
}

export async function signOut(db: Db, session: Session, everywhere: boolean): Promise<void> {
  await db
    .delete(sessions)
    .where(everywhere ? eq(sessions.userId, session.userId) : eq(sessions.tokenHash, session.tokenHash));
}
