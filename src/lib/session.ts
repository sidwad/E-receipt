import { getDb } from "@/db/client";
import type { User } from "@/db/schema";
import { ensureUser } from "./users";

/**
 * The signed-in user. Until Supabase Auth is wired in, the app is single-owner:
 * the owner is OWNER_EMAIL, and the whole site is protected by APP_PASSWORD
 * (see src/middleware.ts).
 */
export async function currentUser(): Promise<User> {
  const db = await getDb();
  return ensureUser(db, {
    name: process.env.OWNER_NAME || "Owner",
    email: process.env.OWNER_EMAIL || "owner@example.com",
  });
}
