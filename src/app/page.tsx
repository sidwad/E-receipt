import Link from "next/link";
import { getDb } from "@/db/client";
import { listCompanies } from "@/lib/companies";
import { formatCents } from "@/lib/money";
import { buildAnnualReport } from "@/lib/report/build";
import { currentUser } from "@/lib/session";
import { CompanyYearPicker, resolvePicker } from "./_components/picker";

export const dynamic = "force-dynamic";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default async function Overview({ searchParams }: { searchParams: Promise<{ company?: string; year?: string }> }) {
  const user = await currentUser();
  const db = await getDb();
  const companies = await listCompanies(db, user.id);
  if (companies.length === 0) {
    return (
      <div className="card">
        <h1 className="text-lg font-semibold">Welcome</h1>
        <p className="mt-2 text-sm text-slate-600">Start by adding your companies. Each one gets its own forwarding address and annual report.</p>
        <Link href="/companies" className="btn mt-4">Add a company</Link>
      </div>
    );
  }
  const { company, year } = resolvePicker(companies, await searchParams, user.defaultCompanyId);
  const r = await buildAnnualReport(db, user.id, company.id, year);
  const monthly = Array.from({ length: 12 }, (_, i) => r.byCategoryMonth.reduce((a, c) => a + c.months[i], 0));
  const peak = Math.max(1, ...monthly);

  return (
    <div className="space-y-6">
      <CompanyYearPicker companies={companies} companyId={company.id} year={year} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Spent" value={formatCents(r.totalCents)} className="col-span-2 sm:col-span-1" />
        <Stat label="Expenses" value={String(r.expenseCount)} />
        <Stat label="Missing receipts" value={String(r.missingReceipts.length)} warn={r.missingReceipts.length > 0} />
      </div>

      <section className="card">
        <h2 className="mb-3 text-sm font-semibold">By month</h2>
        <div className="flex h-32 items-end gap-1">
          {monthly.map((v, i) => (
            <div key={i} className="flex h-full flex-1 flex-col items-center gap-1">
              <div className="flex w-full flex-1 items-end">
                <div className="w-full rounded-t bg-slate-700" style={{ height: `${(v / peak) * 100}%` }} title={formatCents(v)} />
              </div>
              <span className="text-[10px] text-slate-500">{MONTHS[(company.fiscalYearStartMonth - 1 + i) % 12]}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <h2 className="mb-3 text-sm font-semibold">By category</h2>
        {r.byCategoryMonth.length === 0 ? (
          <p className="text-sm text-slate-500">No expenses yet for {year}.</p>
        ) : (
          <table className="w-full text-sm">
            <tbody>
              {r.byCategoryMonth.map((c) => (
                <tr key={c.category} className="border-t border-slate-100">
                  <td className="py-1.5">{c.category}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatCents(c.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="flex gap-2">
        <Link className="btn" href={`/expenses?company=${company.id}&year=${year}`}>Add or review expenses</Link>
        <Link className="btn-quiet" href={`/reports?year=${year}`}>Reports</Link>
      </div>
    </div>
  );
}

function Stat({ label, value, warn, className = "" }: { label: string; value: string; warn?: boolean; className?: string }) {
  return (
    <div className={`card ${className}`}>
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-1 text-xl font-semibold tabular-nums ${warn ? "text-amber-700" : ""}`}>{value}</div>
    </div>
  );
}
