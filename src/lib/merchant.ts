/** Normalize a merchant name so "SHELL OIL 57442", "Shell" and "shell #12" match. */
export function normalizeMerchant(name: string): string {
  return name
    .toLowerCase()
    .replace(/[#*]\s*\d+/g, " ")
    .replace(/\b(inc|llc|ltd|co|corp|store|oil)\b\.?/g, " ")
    .replace(/\d{3,}/g, " ")
    .replace(/[^a-z0-9&]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}
