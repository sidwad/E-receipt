import { getDb } from "@/db/client";
import { countRecoveryCodes } from "@/lib/auth/service";
import { currentUser, signInDisabled } from "@/lib/session";
import { signOutAction } from "./actions";
import { NewRecoveryCodesForm, ReplaceAuthenticatorForm } from "./code-forms";

export const dynamic = "force-dynamic";

export default async function SecurityPage() {
  const user = await currentUser();
  if (signInDisabled()) {
    return <p className="text-sm text-slate-600">Sign-in is off because APP_PASSWORD isn&apos;t set. This only happens in local development.</p>;
  }
  const left = await countRecoveryCodes(await getDb(), user.id);

  return (
    <div className="space-y-6">
      <h1 className="text-lg font-semibold">Security</h1>
      <section className="card space-y-3">
        <h2 className="font-semibold">Authenticator app</h2>
        <p className="text-sm text-slate-600">
          Two-step sign-in is on. If you have a new phone, set it up here. The old one stops working and other devices are signed out.
        </p>
        <ReplaceAuthenticatorForm />
      </section>
      <section className="card space-y-3">
        <h2 className="font-semibold">Recovery codes</h2>
        <p className={`text-sm ${left <= 3 ? "text-amber-800" : "text-slate-600"}`}>
          {left} unused {left === 1 ? "code" : "codes"} left. New codes replace the old ones.
        </p>
        <NewRecoveryCodesForm />
      </section>
      <section className="card flex flex-wrap items-center gap-2">
        <form action={signOutAction.bind(null, false)}>
          <button className="btn-quiet" type="submit">Sign out</button>
        </form>
        <form action={signOutAction.bind(null, true)}>
          <button className="btn-quiet" type="submit">Sign out on all devices</button>
        </form>
      </section>
    </div>
  );
}
