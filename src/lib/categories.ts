import { and, asc, eq, isNull, or } from "drizzle-orm";
import type { Db } from "@/db/client";
import { categories, type Category } from "@/db/schema";
import { TAX_KINDS } from "./tax-forms";

/** Categories usable for a company: the user's shared ones plus that company's own. */
export function listCategories(db: Db, userId: string, companyId?: string): Promise<Category[]> {
  const scope = companyId
    ? or(isNull(categories.companyId), eq(categories.companyId, companyId))
    : isNull(categories.companyId);
  return db.query.categories.findMany({
    where: and(eq(categories.userId, userId), eq(categories.archived, false), scope),
    orderBy: asc(categories.name),
  });
}

export async function createCategory(
  db: Db,
  userId: string,
  input: { name: string; taxKind: string; companyId?: string | null },
): Promise<Category> {
  if (!(TAX_KINDS as readonly string[]).includes(input.taxKind)) {
    throw new Error(`Unknown tax kind: ${input.taxKind}`);
  }
  const [row] = await db
    .insert(categories)
    .values({ userId, name: input.name.trim(), taxKind: input.taxKind, companyId: input.companyId ?? null })
    .returning();
  return row;
}

export async function uncategorizedId(db: Db, userId: string): Promise<string | null> {
  const row = await db.query.categories.findFirst({
    where: and(eq(categories.userId, userId), eq(categories.name, "Uncategorized")),
  });
  return row?.id ?? null;
}
