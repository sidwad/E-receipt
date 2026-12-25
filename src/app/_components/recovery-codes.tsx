"use client";

import { useState } from "react";

export function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Save these somewhere safe, such as a password manager. Each one signs you in once if you lose your phone. They won&apos;t
        be shown again.
      </p>
      <ul className="grid grid-cols-2 gap-2 rounded-md bg-slate-100 p-3 text-center font-mono text-sm">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex gap-2">
        <button type="button" className="btn-quiet" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}>
          {copied ? "Copied" : "Copy"}
        </button>
        <a className="btn-quiet" download="expenses-recovery-codes.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}>
          Download
        </a>
      </div>
    </div>
  );
}
