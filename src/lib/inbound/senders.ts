import { and, eq, isNotNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { contactPoints, users } from "@/db/schema";

export function normalizePhone(p: string): string {
  const digits = p.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  const d = digits.replace(/\D/g, "");
  return d.length === 10 ? `+1${d}` : d.length === 11 && d.startsWith("1") ? `+${d}` : `+${d}`;
}

/** Is this email address allowed to send receipts for this user? */
export async function isAllowedEmail(db: Db, userId: string, email: string): Promise<boolean> {
  const addr = email.trim().toLowerCase();
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (user?.email === addr) return true;
  const cp = await db.query.contactPoints.findFirst({
    where: and(
      eq(contactPoints.userId, userId),
      eq(contactPoints.kind, "email"),
      eq(contactPoints.value, addr),
      isNotNull(contactPoints.verifiedAt),
    ),
  });
  return Boolean(cp);
}

/** Which user owns this phone number, if any. OWNER_PHONE maps to the owner account. */
export async function userForPhone(db: Db, phone: string): Promise<string | null> {
  const value = normalizePhone(phone);
  const cp = await db.query.contactPoints.findFirst({
    where: and(eq(contactPoints.kind, "phone"), eq(contactPoints.value, value), isNotNull(contactPoints.verifiedAt)),
  });
  if (cp) return cp.userId;
  const owner = process.env.OWNER_PHONE;
  if (owner && normalizePhone(owner) === value) {
    const email = (process.env.OWNER_EMAIL || "owner@example.com").toLowerCase();
    const u = await db.query.users.findFirst({ where: eq(users.email, email) });
    return u?.id ?? null;
  }
  return null;
}
