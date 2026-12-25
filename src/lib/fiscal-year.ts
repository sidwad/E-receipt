/**
 * Date range (inclusive start, exclusive end, ISO yyyy-mm-dd) of a tax year.
 * A tax year is named by the calendar year it starts in; with startMonth 1 it is
 * simply the calendar year.
 */
export function taxYearRange(year: number, startMonth = 1): { start: string; end: string } {
  const pad = (n: number) => String(n).padStart(2, "0");
  return { start: `${year}-${pad(startMonth)}-01`, end: `${year + 1}-${pad(startMonth)}-01` };
}
