import type { Company } from "@/db/schema";

/** Company + year switcher; a plain GET form so it works without JavaScript. */
export function CompanyYearPicker({
  companies,
  companyId,
  year,
  allOption = false,
}: {
  companies: Company[];
  companyId: string;
  year: number;
  allOption?: boolean;
}) {
  const now = new Date().getFullYear();
  const years = Array.from({ length: 6 }, (_, i) => now - i);
  return (
    <form className="flex flex-wrap items-end gap-2" method="get">
      <div>
        <label className="label" htmlFor="company">Company</label>
        <select id="company" name="company" defaultValue={companyId} className="input">
          {allOption && <option value="all">All companies</option>}
          {companies.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="year">Tax year</label>
        <select id="year" name="year" defaultValue={year} className="input">
          {years.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>
      <button className="btn-quiet h-[38px]" type="submit">Show</button>
    </form>
  );
}

export function resolvePicker(
  companies: Company[],
  params: { company?: string; year?: string },
  defaultCompanyId: string | null,
) {
  const year = Number(params.year) || new Date().getFullYear();
  const company =
    companies.find((c) => c.id === params.company) ??
    companies.find((c) => c.id === defaultCompanyId) ??
    companies[0];
  return { company, year };
}
