import Link from "next/link";
import { getDb } from "@/db/client";
import { listCategories } from "@/lib/categories";
import { listCompanies } from "@/lib/companies";
import { listCompanyYear } from "@/lib/expenses";
import { formatCents } from "@/lib/money";
import { currentUser } from "@/lib/session";
import { RECEIPT_REQUIRED_CENTS } from "@/lib/tax-forms";
import { createExpenseAction } from "../actions";
import { ExpenseForm } from "../_components/expense-form";
import { CompanyYearPicker, resolvePicker } from "../_components/picker";

export const dynamic = "force-dynamic";

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ company?: string; year?: string }> }) {
  const user = await currentUser();
  const db = await getDb();
  const companies = await listCompanies(db, user.id);
  if (companies.length === 0) {
    return (
      <p className="text-sm">
        Add a company first on the <Link className="underline" href="/companies">Companies</Link> page.
      </p>
    );
  }
  const { company, year } = resolvePicker(companies, await searchParams, user.defaultCompanyId);
  const [rows, categories] = await Promise.all([
    listCompanyYear(db, user.id, company.id, year, "desc"),
    listCategories(db, user.id, company.id),
  ]);

  return (
    <div className="space-y-6">
      <ExpenseForm
        action={createExpenseAction}
        companies={companies}
        categories={categories}
        initial={{ companyId: company.id, date: new Date().toISOString().slice(0, 10), merchant: "", amount: "", categoryId: "", note: "", isDeductible: true }}
      />
      <CompanyYearPicker companies={companies} companyId={company.id} year={year} />
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Merchant</th>
              <th className="px-3 py-2">Category</th>
              <th className="hidden px-3 py-2 sm:table-cell">Receipt</th>
              <th className="px-3 py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-slate-500">No expenses for {company.name} in {year}.</td>
              </tr>
            )}
            {rows.map((e) => (
              <tr key={e.id} className="border-t border-slate-100">
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{e.date.slice(5)}</td>
                <td className="px-3 py-2">
                  <Link className="hover:underline" href={`/expenses/${e.id}`}>{e.merchant}</Link>
                  {e.note && <div className="text-xs text-slate-500">{e.note}</div>}
                  {!e.receiptFileKey && e.amountCents >= RECEIPT_REQUIRED_CENTS && (
                    <div className="text-xs text-amber-700">needs a receipt</div>
                  )}
                </td>
                <td className="px-3 py-2">{e.categoryName ?? <span className="text-amber-700">Uncategorized</span>}</td>
                <td className="hidden px-3 py-2 sm:table-cell">
                  {e.receiptFileKey ? (
                    <a className="text-slate-600 underline" href={`/api/receipts/${e.receiptId}`} target="_blank">view</a>
                  ) : (
                    <span className="text-slate-400">none</span>
                  )}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{formatCents(e.amountCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
