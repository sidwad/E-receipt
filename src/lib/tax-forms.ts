import type { EntityType, TaxForm } from "@/db/schema";

/**
 * Kinds of business expense. Each category points at one kind, and each tax form
 * maps a kind to the line it is reported on. This is a starting point for the
 * owner or their accountant to review; it is not tax advice.
 */
export const TAX_KINDS = [
  "advertising",
  "car_truck",
  "commissions_fees",
  "contract_labor",
  "insurance",
  "interest",
  "legal_professional",
  "office",
  "rent_equipment",
  "rent_property",
  "repairs",
  "supplies",
  "taxes_licenses",
  "travel",
  "meals",
  "utilities",
  "wages",
  "other",
  "not_deductible",
] as const;
export type TaxKind = (typeof TAX_KINDS)[number];

export const TAX_FORM_LABELS: Record<TaxForm, string> = {
  schedule_c: "Schedule C (Form 1040)",
  form_1065: "Form 1065",
  form_1120s: "Form 1120-S",
  form_1120: "Form 1120",
};

export const ENTITY_TYPE_LABELS: Record<EntityType, string> = {
  sole_prop: "Sole proprietorship",
  single_member_llc: "Single-member LLC",
  partnership: "Partnership",
  multi_member_llc: "Multi-member LLC",
  s_corp: "S corporation",
  c_corp: "C corporation",
};

/** Default return for an entity type. LLCs that elected corporate treatment can override. */
export function defaultTaxForm(entity: EntityType): TaxForm {
  switch (entity) {
    case "sole_prop":
    case "single_member_llc":
      return "schedule_c";
    case "partnership":
    case "multi_member_llc":
      return "form_1065";
    case "s_corp":
      return "form_1120s";
    case "c_corp":
      return "form_1120";
  }
}

// Schedule C Part II line labels.
const SCHEDULE_C: Record<TaxKind, string> = {
  advertising: "Line 8 Advertising",
  car_truck: "Line 9 Car and truck expenses",
  commissions_fees: "Line 10 Commissions and fees",
  contract_labor: "Line 11 Contract labor",
  insurance: "Line 15 Insurance (other than health)",
  interest: "Line 16b Interest (other)",
  legal_professional: "Line 17 Legal and professional services",
  office: "Line 18 Office expense",
  rent_equipment: "Line 20a Rent or lease: vehicles, machinery, equipment",
  rent_property: "Line 20b Rent or lease: other business property",
  repairs: "Line 21 Repairs and maintenance",
  supplies: "Line 22 Supplies",
  taxes_licenses: "Line 23 Taxes and licenses",
  travel: "Line 24a Travel",
  meals: "Line 24b Deductible meals",
  utilities: "Line 25 Utilities",
  wages: "Line 26 Wages",
  other: "Line 27a Other expenses",
  not_deductible: "Not deductible",
};

// Business returns: line labels only. Line numbers shift between years, so the
// accountant places them; expenses without a dedicated line go to "Other deductions".
const FORM_1065: Record<TaxKind, string> = {
  advertising: "Other deductions: Advertising",
  car_truck: "Other deductions: Auto and truck",
  commissions_fees: "Other deductions: Commissions and fees",
  contract_labor: "Other deductions: Contract labor",
  insurance: "Other deductions: Insurance",
  interest: "Interest",
  legal_professional: "Other deductions: Legal and professional",
  office: "Other deductions: Office expense",
  rent_equipment: "Rent",
  rent_property: "Rent",
  repairs: "Repairs and maintenance",
  supplies: "Other deductions: Supplies",
  taxes_licenses: "Taxes and licenses",
  travel: "Other deductions: Travel",
  meals: "Other deductions: Meals (50%)",
  utilities: "Other deductions: Utilities",
  wages: "Salaries and wages",
  other: "Other deductions",
  not_deductible: "Not deductible",
};

const FORM_1120S: Record<TaxKind, string> = {
  ...FORM_1065,
  advertising: "Advertising",
  rent_equipment: "Rents",
  rent_property: "Rents",
};

const FORM_1120: Record<TaxKind, string> = { ...FORM_1120S };

const MAPS: Record<TaxForm, Record<TaxKind, string>> = {
  schedule_c: SCHEDULE_C,
  form_1065: FORM_1065,
  form_1120s: FORM_1120S,
  form_1120: FORM_1120,
};

export function taxLineFor(form: TaxForm, kind: string): string {
  const map = MAPS[form];
  return (map as Record<string, string>)[kind] ?? map.other;
}

/** Share of the amount that is deductible. Business meals are generally 50%. */
export function deductibleShare(kind: string): number {
  if (kind === "meals") return 0.5;
  if (kind === "not_deductible") return 0;
  return 1;
}

/** Default categories created for every new user (shared across companies). */
export const DEFAULT_CATEGORIES: { name: string; taxKind: TaxKind }[] = [
  { name: "Advertising and marketing", taxKind: "advertising" },
  { name: "Auto: Fuel", taxKind: "car_truck" },
  { name: "Auto: Maintenance and parking", taxKind: "car_truck" },
  { name: "Bank and payment fees", taxKind: "commissions_fees" },
  { name: "Contractors", taxKind: "contract_labor" },
  { name: "Insurance", taxKind: "insurance" },
  { name: "Legal and accounting", taxKind: "legal_professional" },
  { name: "Office expenses", taxKind: "office" },
  { name: "Software and subscriptions", taxKind: "office" },
  { name: "Equipment rental", taxKind: "rent_equipment" },
  { name: "Office rent", taxKind: "rent_property" },
  { name: "Repairs and maintenance", taxKind: "repairs" },
  { name: "Supplies", taxKind: "supplies" },
  { name: "Taxes and licenses", taxKind: "taxes_licenses" },
  { name: "Travel: Airfare and lodging", taxKind: "travel" },
  { name: "Meals (business)", taxKind: "meals" },
  { name: "Phone and internet", taxKind: "utilities" },
  { name: "Utilities", taxKind: "utilities" },
  { name: "Other business expense", taxKind: "other" },
  { name: "Personal (not deductible)", taxKind: "not_deductible" },
  { name: "Uncategorized", taxKind: "other" },
];

/** IRS generally expects documentary evidence for expenses of $75 or more, and all lodging. */
export const RECEIPT_REQUIRED_CENTS = 7500;
