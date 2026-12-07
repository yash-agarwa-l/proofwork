import { expect, it } from "vitest";
import { auditLog, candidate, candidateFact, emailCandidate, founder, outreach, suppression } from "@/db/schema";
import { deleteCandidate, deleteFounder } from "@/lib/privacy";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();

it("deletes a visitor, then a founder, and logs both", async () => {
  const d = await seedBasic(t.db);
  await t.db.insert(outreach).values({ candidateId: d.candidate.id, founderId: d.founder.id, mode: "advice" });
  await t.db.insert(emailCandidate).values({ founderId: d.founder.id, address: "asha@ledgerly.example", pattern: "{first}", class: "guess" });
  await deleteCandidate(d.candidate.id);
  for (const table of [candidate, candidateFact, outreach]) expect(await t.db.select().from(table)).toHaveLength(0);
  expect(await deleteFounder(d.founder.id)).toBe(true);
  expect(await deleteFounder(d.founder.id)).toBe(false);
  expect(await t.db.select().from(founder)).toHaveLength(0);
  expect((await t.db.select().from(suppression)).map((s) => s.value)).toEqual(["asha@ledgerly.example"]);
  expect((await t.db.select().from(auditLog)).map((a) => a.action)).toEqual(["delete_all_data", "delete_founder"]);
});
