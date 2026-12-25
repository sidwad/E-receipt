import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { merchantRules } from "@/db/schema";
import { normalizeMerchant } from "./merchant";

/** Remember that this merchant belongs to this company and category. */
export async function learnRule(
  db: Db,
  userId: string,
  merchant: string,
  target: { companyId: string; categoryId: string | null },
): Promise<void> {
  const merchantKey = normalizeMerchant(merchant);
  if (!merchantKey) return;
  await db
    .insert(merchantRules)
    .values({ userId, merchantKey, companyId: target.companyId, categoryId: target.categoryId, hits: 0 })
    .onConflictDoUpdate({
      target: [merchantRules.userId, merchantRules.merchantKey],
      set: { companyId: target.companyId, categoryId: target.categoryId },
    });
}

export async function findRule(db: Db, userId: string, merchant: string) {
  const merchantKey = normalizeMerchant(merchant);
  if (!merchantKey) return null;
  const rule = await db.query.merchantRules.findFirst({
    where: and(eq(merchantRules.userId, userId), eq(merchantRules.merchantKey, merchantKey)),
  });
  if (rule) {
    await db
      .update(merchantRules)
      .set({ hits: sql`${merchantRules.hits} + 1` })
      .where(eq(merchantRules.id, rule.id));
  }
  return rule ?? null;
}
