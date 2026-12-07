import { expect, it } from "vitest";
import { llmUsage, outreach } from "@/db/schema";
import { finderCost, paidCostInr, pricing, USD_INR } from "@/lib/costs";
import { getUsage } from "@/lib/costs/usage";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();
const llm = pricing.llm[0]!;

it("prices tokens from the pricing file", () => {
  expect(paidCostInr(llm.model, 1_000_000, 0)).toBeCloseTo(llm.inputUsdPerMTok * USD_INR);
  expect(paidCostInr("unknown", 1, 1)).toBeNull();
});

it("charges only for the hours a run uses", () => {
  const c = finderCost({ founders: 1000, candidatesPerFounder: 4, secondsPerProbe: 3.6, parallelHosts: 1, vpsInrPerMonth: 730 });
  expect(c.hours).toBeCloseTo(4);
  expect(c.per1000Inr).toBeCloseTo(4);
  expect(finderCost({ founders: 0, candidatesPerFounder: 4, secondsPerProbe: 3, parallelHosts: 0, vpsInrPerMonth: 1 }).per1000Inr).toBe(0);
});

it("counts only this visitor's usage and leaves CV parsing out of the cost per email", async () => {
  const d = await seedBasic(t.db);
  await t.db.insert(outreach).values({ candidateId: d.candidate.id, founderId: d.founder.id, mode: "advice" });
  const row = { provider: "groq", model: llm.model, inputTokens: 1000, outputTokens: 100 };
  await t.db.insert(llmUsage).values([{ ...row, feature: "compose", candidateId: d.candidate.id }, { ...row, feature: "cv_extract", candidateId: d.candidate.id }, { ...row, feature: "compose" }]);
  const u = await getUsage(d.candidate.id);
  expect(u.inputTokens).toBe(2000);
  expect(u.costInr).toBe(0);
  expect(u.paidPerEmailInr).toBeCloseTo(paidCostInr(llm.model, 1000, 100)!);
});
