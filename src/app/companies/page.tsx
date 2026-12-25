import { getDb } from "@/db/client";
import { inboundAddress, listCompanies } from "@/lib/companies";
import { currentUser } from "@/lib/session";
import { ENTITY_TYPE_LABELS, TAX_FORM_LABELS } from "@/lib/tax-forms";
import { CompanyForm } from "./company-form";

export const dynamic = "force-dynamic";

export default async function CompaniesPage() {
  const user = await currentUser();
  const companies = await listCompanies(await getDb(), user.id);
  const sms = process.env.TWILIO_PHONE_NUMBER;

  return (
    <div className="space-y-6">
      <h1 className="text-lg font-semibold">Companies</h1>
      <div className="space-y-3">
        {companies.map((c) => (
          <div key={c.id} className="card">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">
                {c.name} {c.id === user.defaultCompanyId && <span className="ml-1 text-xs font-normal text-slate-500">(default)</span>}
              </h2>
              <span className="text-xs text-slate-500">
                {ENTITY_TYPE_LABELS[c.entityType]} · {TAX_FORM_LABELS[c.taxForm]}
              </span>
            </div>
            <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-[10rem_1fr]">
              <dt className="text-slate-500">Forward receipts to</dt>
              <dd className="break-all font-mono text-xs">{inboundAddress(c)}</dd>
              <dt className="text-slate-500">Text tag</dt>
              <dd className="font-mono text-xs">
                #{c.shortCode}
                {sms && <span className="ml-2 font-sans text-slate-500">at {sms}</span>}
              </dd>
            </dl>
          </div>
        ))}
        {companies.length === 0 && <p className="text-sm text-slate-500">No companies yet.</p>}
      </div>
      <CompanyForm />
    </div>
  );
}
