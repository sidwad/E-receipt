"use client";

import { useActionState } from "react";
import { resolveReviewAction } from "../actions";

interface Option {
  id: string;
  name: string;
}

export function ReviewForm({
  receiptId,
  companies,
  categories,
  initial,
}: {
  receiptId: string;
  companies: Option[];
  categories: Option[];
  initial: { companyId: string; date: string; merchant: string; amount: string; categoryId: string };
}) {
  const [state, action, pending] = useActionState(resolveReviewAction.bind(null, receiptId), {});
  const id = (f: string) => `${f}-${receiptId}`;
  return (
    <form action={action} className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      <div className="col-span-2 sm:col-span-1">
        <label className="label" htmlFor={id("company")}>Company</label>
        <select id={id("company")} name="companyId" defaultValue={initial.companyId} className="input">
          {companies.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor={id("date")}>Date</label>
        <input id={id("date")} name="date" type="date" required defaultValue={initial.date} className="input" />
      </div>
      <div>
        <label className="label" htmlFor={id("amount")}>Amount</label>
        <input id={id("amount")} name="amount" inputMode="decimal" required defaultValue={initial.amount} className="input" />
      </div>
      <div className="col-span-2 sm:col-span-1">
        <label className="label" htmlFor={id("merchant")}>Merchant</label>
        <input id={id("merchant")} name="merchant" required defaultValue={initial.merchant} className="input" />
      </div>
      <div className="col-span-2 sm:col-span-1">
        <label className="label" htmlFor={id("category")}>Category</label>
        <select id={id("category")} name="categoryId" defaultValue={initial.categoryId} className="input">
          <option value="">Uncategorized</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>
      <div className="col-span-2 flex items-center gap-3 sm:col-span-5">
        <button className="btn" type="submit" disabled={pending}>{pending ? "Saving..." : "Looks right, file it"}</button>
        {state.error && <span className="text-sm text-red-700">{state.error}</span>}
        {state.ok && <span className="text-sm text-green-700">{state.ok}</span>}
      </div>
    </form>
  );
}
