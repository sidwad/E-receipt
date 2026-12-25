"use client";

import { useActionState, useEffect, useRef } from "react";
import { captureAction } from "../actions";

export function CaptureForm({ companies, companyId }: { companies: { id: string; name: string }[]; companyId: string }) {
  const [state, action, pending] = useActionState(captureAction, {});
  const fileRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && fileRef.current) fileRef.current.value = "";
  }, [state]);

  return (
    <form ref={formRef} action={action} className="card space-y-4">
      <div>
        <label className="label" htmlFor="companyId">Company</label>
        <select id="companyId" name="companyId" defaultValue={companyId} className="input">
          {companies.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>
      <label className="flex h-40 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 text-sm text-slate-600 hover:bg-slate-100">
        <span className="text-base font-medium text-slate-800">{pending ? "Reading..." : "Tap to take a photo"}</span>
        <span className="mt-1">or choose images or PDFs</span>
        <input
          ref={fileRef}
          type="file"
          name="receipt"
          accept="image/*,application/pdf"
          capture="environment"
          multiple
          className="sr-only"
          disabled={pending}
          onChange={() => formRef.current?.requestSubmit()}
        />
      </label>
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
      {state.ok && <p className="whitespace-pre-line text-sm text-green-800">{state.ok}</p>}
    </form>
  );
}
