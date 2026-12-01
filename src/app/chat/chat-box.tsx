"use client";

import { useRef, useState, useTransition } from "react";
import { chatAction } from "../actions";

type Msg = { role: "user" | "assistant"; text: string; sms?: boolean };

const EXAMPLES = [
  "How much did each company spend this year?",
  "What's in my review queue?",
  "Lunch with a client, 42.50",
  "Send me this year's report",
];

export function ChatBox({ initial, enabled }: { initial: Msg[]; enabled: boolean }) {
  const [messages, setMessages] = useState<Msg[]>(initial);
  const [pending, start] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  const send = (text: string) => {
    const t = text.trim();
    if (!t || pending) return;
    setMessages((m) => [...m, { role: "user", text: t }]);
    if (inputRef.current) inputRef.current.value = "";
    start(async () => {
      const { reply } = await chatAction(t);
      if (reply) setMessages((m) => [...m, { role: "assistant", text: reply }]);
    });
  };

  return (
    <div className="card flex flex-col gap-3">
      {!enabled && (
        <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">The assistant turns on once an Anthropic API key is added.</p>
      )}
      <div className="flex max-h-[60vh] min-h-48 flex-col gap-2 overflow-y-auto">
        {messages.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((e) => (
              <button key={e} type="button" className="btn-quiet text-xs" onClick={() => send(e)}>
                {e}
              </button>
            ))}
          </div>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${
              m.role === "user" ? "self-end bg-slate-900 text-white" : "self-start bg-slate-100 text-slate-900"
            }`}
          >
            {m.text}
            {m.sms && <span className="ml-2 text-[10px] opacity-60">by text</span>}
          </div>
        ))}
        {pending && <div className="self-start rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-500">Thinking...</div>}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(inputRef.current?.value ?? "");
        }}
      >
        <input ref={inputRef} className="input" placeholder="Ask about your expenses, or add one" disabled={pending} />
        <button className="btn" type="submit" disabled={pending}>Send</button>
      </form>
    </div>
  );
}
