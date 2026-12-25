import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import type { Session, User } from "@/db/schema";
import { findSession, SESSION_DAYS } from "./auth/service";
import { SESSION_COOKIE } from "./session-cookie";
import { ensureUser } from "./users";

/** The app is single-owner: whoever signs in is OWNER_EMAIL. */
export async function ownerUser(): Promise<User> {
  return ensureUser(await getDb(), {
    name: process.env.OWNER_NAME || "Owner",
    email: process.env.OWNER_EMAIL || "owner@example.com",
  });
}

/** Local development without APP_PASSWORD skips sign-in. Never true in production. */
export function signInDisabled(): boolean {
  return !process.env.APP_PASSWORD && process.env.NODE_ENV !== "production";
}

/** The session in the cookie, at any stage of signing in. Most code wants currentUser instead. */
export async function readSession(): Promise<{ session: Session; user: User } | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? findSession(await getDb(), token) : null;
}

/**
 * The signed-in user, or a redirect to the sign-in page.
 * This is the real access check: the middleware only looks for a cookie, so
 * every page, action and route that touches data must call this.
 */
export async function currentUser(): Promise<User> {
  if (signInDisabled()) return ownerUser();
  const current = await readSession();
  if (current?.session.stage !== "full") redirect("/login");
  return current.user;
}

export async function setSessionCookie(token: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
