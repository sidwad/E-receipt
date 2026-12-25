"use client";

import { useActionState } from "react";
import { CodeInput } from "../_components/code-input";
import { RecoveryCodes } from "../_components/recovery-codes";
import type { SetupState } from "../login/actions";
import { newRecoveryCodesAction, replaceAuthenticatorAction } from "./actions";

type Props = {
  id: string;
  submit: string;
  action: (state: SetupState, form: FormData) => Promise<SetupState>;
};

function CodeForm({ id, submit, action: serverAction }: Props) {
  const [state, action, pending] = useActionState(serverAction, {});
  if (state.recoveryCodes) return <RecoveryCodes codes={state.recoveryCodes} />;
  return (
    <form action={action} className="space-y-3">
      <div className="flex items-end gap-2">
        <div className="w-48">
          <CodeInput id={id} label="Current code or recovery code" recovery />
        </div>
        <button className="btn" disabled={pending} type="submit">{submit}</button>
      </div>
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
    </form>
  );
}

export function ReplaceAuthenticatorForm() {
  return <CodeForm id="replace-code" submit="Set up new app" action={replaceAuthenticatorAction} />;
}

export function NewRecoveryCodesForm() {
  return <CodeForm id="recovery-code" submit="Get new codes" action={newRecoveryCodesAction} />;
}
