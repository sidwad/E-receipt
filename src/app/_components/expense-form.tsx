"use client";

import { useActionState, useEffect, useRef } from "react";
import type { ActionState } from "../actions";

interface Option {
  id: string;
  name: string;
}

export interface ExpenseFormValues {
  companyId: string;
  date: string;
  merchant: string;
  amount: string;
  categoryId: string;
  note: string;
  isDeductible: boolean;
}

export function ExpenseForm({
  action,
  companies,
  categories,
  initial,
  editing = false,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  companies: Option[];
  categories: Option[];
  initial: ExpenseFormValues;
  editing?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && !editing) formRef.current?.reset();
  }, [state, editing]);

  return (
    <form ref={formRef} action={formAction} className="card grid grid-cols-2 gap-3 sm:grid-cols-6">
      <div className="col-span-2 sm:col-span-2">
        <label className="label" htmlFor="companyId">Company</label>
        <select id="companyId" name="companyId" defaultValue={initial.companyId} className="input">
          {companies.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>
      <div className="col-span-1 sm:col-span-2">
        <label className="label" htmlFor="date">Date</label>
        <input id="date" name="date" type="date" required defaultValue={initial.date} className="input" />
      </div>
      <div className="col-span-1 sm:col-span-2">
        <label className="label" htmlFor="amount">Amount (USD)</label>
        <input id="amount" name="amount" inputMode="decimal" required placeholder="84.12" defaultValue={initial.amount} className="input" />
      </div>
      <div className="col-span-2 sm:col-span-3">
        <label className="label" htmlFor="merchant">Merchant</label>
        <input id="merchant" name="merchant" required placeholder="Costco" defaultValue={initial.merchant} className="input" />
      </div>
      <div className="col-span-2 sm:col-span-3">
        <label className="label" htmlFor="categoryId">Category</label>
        <select id="categoryId" name="categoryId" defaultValue={initial.categoryId} className="input">
          <option value="">Uncategorized</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>
      <div className="col-span-2 sm:col-span-3">
        <label className="label" htmlFor="note">Note</label>
        <input id="note" name="note" placeholder="Client lunch with J. Smith" defaultValue={initial.note} className="input" />
      </div>
      <div className="col-span-2 sm:col-span-3">
        <label className="label" htmlFor="receipt">Receipt photo or PDF</label>
        <input id="receipt" name="receipt" type="file" accept="image/*,application/pdf" capture="environment" className="input" />
      </div>
      {editing && (
        <div className="col-span-2 flex flex-col gap-2 text-sm sm:col-span-6">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="isDeductible" defaultChecked={initial.isDeductible} /> Deductible business expense
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="remember" defaultChecked /> Always file this merchant under this company and category
          </label>
        </div>
      )}
      <div className="col-span-2 flex items-center gap-3 sm:col-span-6">
        <button className="btn" disabled={pending} type="submit">{pending ? "Saving..." : editing ? "Save changes" : "Add expense"}</button>
        {state.error && <span className="text-sm text-red-700">{state.error}</span>}
        {state.ok && <span className="text-sm text-green-700">{state.ok}</span>}
      </div>
    </form>
  );
}
