import { getDb } from "@/db/client";
import { buildAnnualReport } from "@/lib/report/build";
import { allCompaniesBundle, companyBundle, companyFilePrefix } from "@/lib/report/bundle";
import { reportCsv } from "@/lib/report/csv";
import { reportPdf } from "@/lib/report/pdf";
import { currentUser } from "@/lib/session";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

function download(data: Uint8Array | string, fileName: string, type: string) {
  return new Response(typeof data === "string" ? data : Buffer.from(data), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const companyId = url.searchParams.get("company") ?? "";
  const year = Number(url.searchParams.get("year"));
  const format = url.searchParams.get("format") ?? "zip";
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return new Response("Bad year", { status: 400 });

  const user = await currentUser();
  const db = await getDb();
  try {
    if (companyId === "all") {
      const b = await allCompaniesBundle(db, getStorage(), user.id, year);
      return download(b.data, b.fileName, "application/zip");
    }
    if (format === "zip") {
      const b = await companyBundle(db, getStorage(), user.id, companyId, year);
      return download(b.data, b.fileName, "application/zip");
    }
    const report = await buildAnnualReport(db, user.id, companyId, year);
    const base = `${companyFilePrefix(report.company.name)}-Expenses-${year}`;
    if (format === "csv") return download(reportCsv(report), `${base}.csv`, "text/csv; charset=utf-8");
    if (format === "pdf") return download(await reportPdf(report), `${base}.pdf`, "application/pdf");
    return new Response("Unknown format", { status: 400 });
  } catch (e) {
    if ((e as Error).message === "Company not found") return new Response("Not found", { status: 404 });
    throw e;
  }
}
