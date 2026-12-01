import { beforeEach, describe, expect, it } from "vitest";
import { createLocalDb, type Db } from "@/db/client";
import { AssistantActions } from "../assistant/tools";
import { createCompany } from "../companies";
import { createExpense, getExpense } from "../expenses";
import { ensureUser } from "../users";

let db: Db;
let userId: string;

beforeEach(async () => {
  db = await createLocalDb();
  userId = (await ensureUser(db, { name: "Owner", email: "owner@example.com" })).id;
  await createCompany(db, userId, { name: "Acme", shortCode: "acme", entityType: "sole_prop" });
  await createCompany(db, userId, { name: "Birchwood", shortCode: "birch", entityType: "s_corp" });
});

const later = () => new Date(Date.now() + 1000);

describe("assistant actions", () => {
  it("adds and finds expenses", async () => {
    const a = new AssistantActions(db, userId, new Date(), "https://app.example.com");
    const added = await a.addExpense({ company: "#acme", date: "2026-11-02", merchant: "Joe's Diner", amount_cents: 4250, category: "meals" });
    expect(added).toMatch(/Added id=.*Joe's Diner \$42.50.*Meals \(business\), Acme/);
    expect(await a.searchExpenses({ text: "joe" })).toMatch(/Joe's Diner \| \$42.50/);
    expect(await a.summarize({ company: "acme", year: 2026, by: "tax_line" })).toMatch(/Line 24b Deductible meals: \$21.25/);
  });

  it("will not confirm a change in the same turn it was proposed", async () => {
    const acme = (await a0()).acme;
    const e = await createExpense(db, userId, { companyId: acme, date: "2026-05-01", merchant: "Staples", amountCents: 6420 });
    const turn1 = new AssistantActions(db, userId, new Date(Date.now() - 1000), "");
    const proposal = await turn1.proposeChange({ expense_id: e.id, company: "Birchwood" });
    const changeId = proposal.match(/change_id=([0-9a-f-]+)/)![1];
    await expect(turn1.confirmChange(changeId)).rejects.toThrow(/same turn/);

    const turn2 = new AssistantActions(db, userId, later(), "");
    expect(await turn2.confirmChange(changeId)).toMatch(/Done/);
    const moved = await getExpense(db, userId, e.id);
    expect(moved?.companyId).not.toBe(acme);

    expect(await turn2.undoLast()).toMatch(/Undid/);
    expect((await getExpense(db, userId, e.id))?.companyId).toBe(acme);
  });

  it("gives a report link", async () => {
    const a = new AssistantActions(db, userId, new Date(), "https://app.example.com");
    expect(await a.reportLink({ company: "Birchwood", year: 2026, format: "pdf" })).toMatch(
      /^https:\/\/app\.example\.com\/api\/reports\?company=[0-9a-f-]+&year=2026&format=pdf/,
    );
  });
});

async function a0() {
  const all = await db.query.companies.findMany();
  return { acme: all.find((c) => c.shortCode === "acme")!.id };
}
