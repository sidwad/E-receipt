import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { listCategories } from "@/lib/categories";
import { listCompanies } from "@/lib/companies";
import { getExpense } from "@/lib/expenses";
import { centsToDecimal } from "@/lib/money";
import { currentUser } from "@/lib/session";
import { deleteExpenseAction, updateExpenseAction } from "../../actions";
import { ExpenseForm } from "../../_components/expense-form";

export const dynamic = "force-dynamic";

export default async function EditExpense({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  const db = await getDb();
  const e = await getExpense(db, user.id, id);
  if (!e) notFound();
  const [companies, categories] = await Promise.all([listCompanies(db, user.id), listCategories(db, user.id, e.companyId)]);
  const back = `/expenses?company=${e.companyId}&year=${e.date.slice(0, 4)}`;

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Edit expense</h1>
      <ExpenseForm
        editing
        action={updateExpenseAction.bind(null, e.id)}
        companies={companies}
        categories={categories}
        initial={{
          companyId: e.companyId,
          date: e.date,
          merchant: e.merchant,
          amount: centsToDecimal(e.amountCents),
          categoryId: e.categoryId ?? "",
          note: e.note ?? "",
          isDeductible: e.isDeductible,
        }}
      />
      {e.receiptId && (
        <a className="btn-quiet" href={`/api/receipts/${e.receiptId}`} target="_blank">View receipt</a>
      )}
      <form action={deleteExpenseAction.bind(null, e.id, back)}>
        <button className="text-sm text-red-700 underline" type="submit">Delete this expense</button>
      </form>
    </div>
  );
}
