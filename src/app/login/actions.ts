"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { AuthError, confirmSetup, signInWithPassword, verifySignIn } from "@/lib/auth/service";
import { ownerUser, readSession, setSessionCookie } from "@/lib/session";

export type LoginState = { error?: string };
export type SetupState = { error?: string; recoveryCodes?: string[] };

function field(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
}

/** The address to count password attempts against. The host's proxy sets these headers. */
async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "unknown";
}

export async function passwordAction(_: LoginState, form: FormData): Promise<LoginState> {
  let stage: "verify" | "setup";
  try {
    const result = await signInWithPassword(await getDb(), await ownerUser(), field(form, "password"), await clientIp());
    await setSessionCookie(result.token);
    stage = result.stage;
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message };
    throw e;
  }
  redirect(`/login/${stage}`);
}

export async function verifyAction(_: LoginState, form: FormData): Promise<LoginState> {
  const current = await readSession();
  if (current?.session.stage !== "verify") redirect("/login");
  let method: "totp" | "recovery";
  try {
    const result = await verifySignIn(await getDb(), current, field(form, "code"));
    await setSessionCookie(result.token);
    method = result.method;
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message };
    throw e;
  }
  // After a recovery code, show how many are left and how to set up a new phone.
  redirect(method === "recovery" ? "/security" : "/");
}

export async function confirmSetupAction(_: SetupState, form: FormData): Promise<SetupState> {
  const current = await readSession();
  if (current?.session.stage !== "setup") redirect("/login");
  try {
    const result = await confirmSetup(await getDb(), current, field(form, "code"));
    await setSessionCookie(result.token);
    return { recoveryCodes: result.recoveryCodes };
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message };
    throw e;
  }
}
