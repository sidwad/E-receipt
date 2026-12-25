import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { categories, users, type User } from "@/db/schema";
import { DEFAULT_CATEGORIES } from "./tax-forms";

/** Find a user by email, creating them with the default categories if new. */
export async function ensureUser(db: Db, input: { name: string; email: string }): Promise<User> {
  const email = input.email.trim().toLowerCase();
  const existing = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (existing) return existing;
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({ name: input.name, email }).returning();
    await tx
      .insert(categories)
      .values(DEFAULT_CATEGORIES.map((c) => ({ ...c, userId: user.id, companyId: null })));
    return user;
  });
}
