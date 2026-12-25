"use client";

import { useActionState } from "react";
import { passwordAction } from "./actions";

export function PasswordForm() {
  const [state, action, pending] = useActionState(passwordAction, {});
  return (
    <form action={action} className="card space-y-4">
      <h1 className="text-lg font-semibold">Sign in to Expenses</h1>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input id="password" name="password" type="password" required autoFocus autoComplete="current-password" className="input" />
      </div>
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <button className="btn w-full" disabled={pending} type="submit">{pending ? "Checking..." : "Continue"}</button>
    </form>
  );
}
