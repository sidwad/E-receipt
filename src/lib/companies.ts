import { randomBytes } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { companies, users, type Company, type EntityType, type TaxForm } from "@/db/schema";
import { defaultTaxForm } from "./tax-forms";

export function slugifyCode(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 16);
}

export interface NewCompany {
  name: string;
  shortCode?: string;
  entityType: EntityType;
  taxForm?: TaxForm;
  taxId?: string | null;
  fiscalYearStartMonth?: number;
}

export async function createCompany(db: Db, userId: string, input: NewCompany): Promise<Company> {
  const name = input.name.trim();
  if (!name) throw new Error("Company name is required");
  const shortCode = slugifyCode(input.shortCode || name);
  if (!shortCode) throw new Error("Short code must contain letters or digits");
  const clash = await findCompanyByCode(db, userId, shortCode);
  if (clash) throw new Error(`Short code "${shortCode}" is already used by ${clash.name}`);
  // Hard-to-guess alias so strangers can't send expenses into the account.
  const inboundAlias = `${shortCode}.${randomBytes(3).toString("hex")}`;
  const [company] = await db
    .insert(companies)
    .values({
      userId,
      name,
      shortCode,
      inboundAlias,
      entityType: input.entityType,
      taxForm: input.taxForm ?? defaultTaxForm(input.entityType),
      taxId: input.taxId || null,
      fiscalYearStartMonth: input.fiscalYearStartMonth ?? 1,
    })
    .returning();
  // The first company becomes the default for receipts with no company tag.
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (user && !user.defaultCompanyId) {
    await db.update(users).set({ defaultCompanyId: company.id }).where(eq(users.id, userId));
  }
  return company;
}

export function listCompanies(db: Db, userId: string): Promise<Company[]> {
  return db.query.companies.findMany({
    where: and(eq(companies.userId, userId), eq(companies.archived, false)),
    orderBy: asc(companies.name),
  });
}

export function getCompany(db: Db, userId: string, companyId: string) {
  return db.query.companies.findFirst({
    where: and(eq(companies.id, companyId), eq(companies.userId, userId)),
  });
}

export function findCompanyByCode(db: Db, userId: string, code: string) {
  return db.query.companies.findFirst({
    where: and(eq(companies.userId, userId), eq(companies.shortCode, slugifyCode(code))),
  });
}

/** Resolve the company that owns a forwarding address local part. */
export function findCompanyByAlias(db: Db, alias: string) {
  return db.query.companies.findFirst({
    where: eq(companies.inboundAlias, alias.trim().toLowerCase()),
  });
}

export function inboundAddress(company: Pick<Company, "inboundAlias">): string {
  const domain = process.env.INBOUND_EMAIL_DOMAIN || "receipts.example.com";
  return `${company.inboundAlias}@${domain}`;
}
