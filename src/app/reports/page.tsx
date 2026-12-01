import { getDb } from "@/db/client";
import { listCompanies } from "@/lib/companies";
import { formatCents } from "@/lib/money";
import { buildAnnualReport } from "@/lib/report/build";
import { currentUser } from "@/lib/session";
import { TAX_FORM_LABELS } from "@/lib/tax-forms";

export const dynamic = "force-dynamic";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await currentUser();
  const db = await getDb();
  const year = Number((await searchParams).year) || new Date().getFullYear();
  const companies = await listCompanies(db, user.id);
  const reports = await Promise.all(companies.map((c) => buildAnnualReport(db, user.id, c.id, year)));
  const now = new Date().getFullYear();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-lg font-semibold">Annual reports</h1>
        <form method="get" className="flex items-end gap-2">
          <select name="year" defaultValue={year} className="input">
            {Array.from({ length: 6 }, (_, i) => now - i).map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <button className="btn-quiet h-[38px]" type="submit">Show</button>
        </form>
      </div>
      {reports.map((r) => {
        const q = `company=${r.company.id}&year=${year}`;
        const unresolved = r.missingReceipts.length + r.expenses.filter((e) => !e.categoryId).length;
        return (
          <div key={r.company.id} className="card space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">{r.company.name}</h2>
              <span className="text-xs text-slate-500">{TAX_FORM_LABELS[r.company.taxForm]}</span>
            </div>
            <p className="text-sm text-slate-600">
              {r.expenseCount} expenses, {formatCents(r.totalCents)} spent, {formatCents(r.deductibleCents)} deductible.
              {unresolved > 0 && <span className="text-amber-700"> {unresolved} items need attention (missing receipts or no category).</span>}
            </p>
            <div className="flex flex-wrap gap-2">
              <a className="btn" href={`/api/reports?${q}&format=zip`}>Download all (zip)</a>
              <a className="btn-quiet" href={`/api/reports?${q}&format=pdf`}>PDF</a>
              <a className="btn-quiet" href={`/api/reports?${q}&format=csv`}>CSV</a>
            </div>
          </div>
        );
      })}
      {companies.length > 1 && (
        <a className="btn" href={`/api/reports?company=all&year=${year}&format=zip`}>Download every company for {year}</a>
      )}
    </div>
  );
}
