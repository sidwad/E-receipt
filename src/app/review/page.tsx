import { getDb } from "@/db/client";
import { listCategories } from "@/lib/categories";
import { listCompanies } from "@/lib/companies";
import { centsToDecimal } from "@/lib/money";
import { reviewQueue } from "@/lib/pipeline";
import { currentUser } from "@/lib/session";
import { dismissReviewAction } from "../actions";
import { ReviewForm } from "./review-form";

export const dynamic = "force-dynamic";

const SOURCE_LABEL = { photo: "Photo", email: "Email", whatsapp: "WhatsApp", chat: "Chat", manual: "Upload" } as const;

export default async function ReviewPage() {
  const user = await currentUser();
  const db = await getDb();
  const [items, companies, categories] = await Promise.all([
    reviewQueue(db, user.id),
    listCompanies(db, user.id),
    listCategories(db, user.id),
  ]);

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Review queue</h1>
      {items.length === 0 && <p className="text-sm text-slate-600">Nothing to review. Every receipt is filed.</p>}
      {items.map(({ receipt, expense, extracted }) => {
        const initial = {
          companyId: expense?.companyId ?? receipt.companyId ?? user.defaultCompanyId ?? companies[0]?.id ?? "",
          date: expense?.date ?? extracted?.date ?? "",
          merchant: expense?.merchant ?? extracted?.merchant ?? "",
          amount:
            expense != null
              ? centsToDecimal(expense.amountCents)
              : extracted?.totalCents != null
                ? centsToDecimal(extracted.totalCents)
                : "",
          categoryId: expense?.categoryId ?? categories.find((c) => c.name === extracted?.category)?.id ?? "",
        };
        return (
          <div key={receipt.id} className="card space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="font-medium text-amber-800">{receipt.reviewReason ?? "Needs a look"}</span>
              <span className="text-xs text-slate-500">
                {SOURCE_LABEL[receipt.source]} · {receipt.receivedAt.toISOString().slice(0, 10)}
                {receipt.fileKey && (
                  <>
                    {" · "}
                    <a className="underline" href={`/api/receipts/${receipt.id}`} target="_blank">view receipt</a>
                  </>
                )}
              </span>
            </div>
            {receipt.rawText && !receipt.fileKey && (
              <p className="rounded bg-slate-50 p-2 text-xs text-slate-600">&ldquo;{receipt.rawText.slice(0, 300)}&rdquo;</p>
            )}
            <ReviewForm receiptId={receipt.id} companies={companies} categories={categories} initial={initial} />
            <form action={dismissReviewAction.bind(null, receipt.id)}>
              <button type="submit" className="text-xs text-slate-500 underline">
                {receipt.status === "duplicate" ? "It's a duplicate, dismiss" : "Not an expense, dismiss"}
              </button>
            </form>
          </div>
        );
      })}
    </div>
  );
}
