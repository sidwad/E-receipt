"use client";

import { useActionState } from "react";
import { createCompanyAction } from "../actions";
import { ENTITY_TYPE_LABELS, TAX_FORM_LABELS } from "@/lib/tax-forms";

export function CompanyForm() {
  const [state, action, pending] = useActionState(createCompanyAction, {});
  return (
    <form action={action} className="card grid gap-3 sm:grid-cols-2">
      <h2 className="font-semibold sm:col-span-2">Add a company</h2>
      <div>
        <label className="label" htmlFor="name">Name</label>
        <input id="name" name="name" required className="input" placeholder="Acme Consulting LLC" />
      </div>
      <div>
        <label className="label" htmlFor="shortCode">Short code for WhatsApp</label>
        <input id="shortCode" name="shortCode" className="input" placeholder="acme" />
      </div>
      <div>
        <label className="label" htmlFor="entityType">Entity type</label>
        <select id="entityType" name="entityType" className="input" defaultValue="single_member_llc">
          {Object.entries(ENTITY_TYPE_LABELS).map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="taxForm">Tax return</label>
        <select id="taxForm" name="taxForm" className="input" defaultValue="">
          <option value="">Default for entity type</option>
          {Object.entries(TAX_FORM_LABELS).map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="taxId">EIN (optional)</label>
        <input id="taxId" name="taxId" className="input" placeholder="12-3456789" />
      </div>
      <div className="flex items-end gap-3">
        <button className="btn" disabled={pending} type="submit">{pending ? "Adding..." : "Add company"}</button>
        {state.error && <span className="text-sm text-red-700">{state.error}</span>}
        {state.ok && <span className="text-sm text-green-700">{state.ok}</span>}
      </div>
    </form>
  );
}
