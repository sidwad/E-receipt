"use client";

import { useActionState, useState } from "react";
import { CodeInput } from "../../_components/code-input";
import { verifyAction } from "../actions";

export function VerifyForm() {
  const [state, action, pending] = useActionState(verifyAction, {});
  const [recovery, setRecovery] = useState(false);
  return (
    <form action={action} className="card space-y-4">
      <h1 className="text-lg font-semibold">Enter your code</h1>
      <p className="text-sm text-slate-600">
        {recovery ? "Use one of the recovery codes you saved. Each works once." : "Open your authenticator app and enter the 6-digit code for Expenses."}
      </p>
      <CodeInput key={String(recovery)} id="code" label={recovery ? "Recovery code" : "6-digit code"} recovery={recovery} />
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <button className="btn w-full" disabled={pending} type="submit">{pending ? "Checking..." : "Sign in"}</button>
      <button type="button" className="w-full text-sm text-slate-600 underline" onClick={() => setRecovery(!recovery)}>
        {recovery ? "Use your authenticator app" : "Lost your phone? Use a recovery code"}
      </button>
    </form>
  );
}
