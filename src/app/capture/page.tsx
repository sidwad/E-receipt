import Link from "next/link";
import { getDb } from "@/db/client";
import { listCompanies } from "@/lib/companies";
import { currentUser } from "@/lib/session";
import { CaptureForm } from "./capture-form";

export const dynamic = "force-dynamic";

export default async function CapturePage({ searchParams }: { searchParams: Promise<{ company?: string }> }) {
  const user = await currentUser();
  const companies = await listCompanies(await getDb(), user.id);
  if (companies.length === 0) {
    return (
      <p className="text-sm">
        Add a company first on the <Link className="underline" href="/companies">Companies</Link> page.
      </p>
    );
  }
  const requested = (await searchParams).company;
  const companyId = companies.find((c) => c.id === requested)?.id ?? user.defaultCompanyId ?? companies[0].id;
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Snap a receipt</h1>
      <CaptureForm companies={companies.map((c) => ({ id: c.id, name: c.name }))} companyId={companyId} />
      <p className="text-xs text-slate-500">
        The receipt is read automatically and filed. Anything unclear goes to the <Link className="underline" href="/review">review queue</Link>.
      </p>
    </div>
  );
}
