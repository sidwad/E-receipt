"use client";

import { useActionState } from "react";
import { CodeInput } from "../../_components/code-input";
import { RecoveryCodes } from "../../_components/recovery-codes";
import { confirmSetupAction } from "../actions";

export function SetupForm({ enrollment }: { enrollment: { qr: string; secret: string } | null }) {
  const [state, action, pending] = useActionState(confirmSetupAction, {});

  if (state.recoveryCodes || !enrollment) {
    return (
      <div className="card space-y-4">
        <h1 className="text-lg font-semibold">Two-step sign-in is on</h1>
        {state.recoveryCodes && <RecoveryCodes codes={state.recoveryCodes} />}
        {/* A full page load, so nothing cached from before sign-in is reused. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="btn w-full" href="/">{state.recoveryCodes ? "I've saved them, continue" : "Continue"}</a>
      </div>
    );
  }

  return (
    <form action={action} className="card space-y-4">
      <h1 className="text-lg font-semibold">Set up two-step sign-in</h1>
      <p className="text-sm text-slate-600">
        Scan this with an authenticator app, such as Google Authenticator, 1Password or Apple Passwords. Then enter the 6-digit code it
        shows.
      </p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={enrollment.qr} alt="QR code for your authenticator app" width={200} height={200} className="mx-auto" />
      <details className="text-sm text-slate-600">
        <summary className="cursor-pointer">Can&apos;t scan it?</summary>
        <p className="mt-2">Enter this key in the app instead:</p>
        <p className="mt-1 break-all font-mono text-xs text-slate-900">{enrollment.secret.match(/.{1,4}/g)?.join(" ")}</p>
      </details>
      <CodeInput id="code" label="6-digit code" />
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <button className="btn w-full" disabled={pending} type="submit">{pending ? "Checking..." : "Turn on"}</button>
    </form>
  );
}
