import "../../helpers/session";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { POST } from "@/app/api/session/route";
import { candidateFact, proofItem } from "@/db/schema";
import { ruleBasedExtract } from "@/lib/intake/extract";
import { getCandidate } from "@/lib/session";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();

it("gives a new profile no facts, proof, goals or story line", async () => {
  await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ from: "blank" }) }));
  const c = (await getCandidate())!;
  expect(c).toMatchObject({ isSample: false, fullName: "", email: null, headline: null, storyLine: null, goals: null, voiceSample: null });
  expect(await t.db.select().from(candidateFact).where(eq(candidateFact.candidateId, c.id))).toEqual([]);
  expect(await t.db.select().from(proofItem).where(eq(proofItem.candidateId, c.id))).toEqual([]);
});

it("uses the alias lists to recognise what a CV says, never to add facts to it", () => {
  expect(ruleBasedExtract("Asha Nair\nSKILLS\nbasket weaving\n").facts).toEqual([]);
  const cv = "Asha Nair\nEDUCATION\nB.E., TIET\nSKILLS\nPostgres, K8s\n";
  const { facts } = ruleBasedExtract(cv);
  expect(facts.length).toBeGreaterThan(0);
  for (const f of facts) expect(cv).toContain(f.value); // the person's own words, not the dictionary's
});
