"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { AuthError, regenerateRecoveryCodes, signOut, startReplacingAuthenticator } from "@/lib/auth/service";
import { clearSessionCookie, readSession, setSessionCookie } from "@/lib/session";
import type { SetupState } from "../login/actions";

async function fullSession() {
  const current = await readSession();
  if (current?.session.stage !== "full") redirect("/login");
  return current;
}

function codeFrom(form: FormData): string {
  const v = form.get("code");
  return typeof v === "string" ? v : "";
}

export async function newRecoveryCodesAction(_: SetupState, form: FormData): Promise<SetupState> {
  const { user } = await fullSession();
  try {
    return { recoveryCodes: await regenerateRecoveryCodes(await getDb(), user, codeFrom(form)) };
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message };
    throw e;
  }
}

export async function replaceAuthenticatorAction(_: SetupState, form: FormData): Promise<SetupState> {
  const current = await fullSession();
  try {
    await setSessionCookie(await startReplacingAuthenticator(await getDb(), current, codeFrom(form)));
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message };
    throw e;
  }
  redirect("/login/setup");
}

export async function signOutAction(everywhere: boolean): Promise<void> {
  const { session } = await fullSession();
  await signOut(await getDb(), session, everywhere);
  await clearSessionCookie();
  redirect("/login");
}
