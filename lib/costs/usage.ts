import { count, eq, sum } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { paidCostInr } from ".";

export const UsageSummary = z.object({
  inputTokens: z.number(),
  outputTokens: z.number(),
  emails: z.number(),
  /** What was actually charged. */
  costInr: z.number(),
  costPerEmailInr: z.number(),
  /** What the same tokens would cost at listed prices. */
  paidCostInr: z.number(),
  paidPerEmailInr: z.number(),
  byFeature: z.array(z.object({ feature: z.string(), provider: z.string(), calls: z.number(), inputTokens: z.number(), outputTokens: z.number() })),
});
export type UsageSummary = z.infer<typeof UsageSummary>;

const EMAIL_FEATURES = ["compose", "compose_sentence"];

export async function getUsage(candidateId: string): Promise<UsageSummary> {
  const db = await getDb();
  const u = schema.llmUsage;
  const rows = await db.select({ feature: u.feature, provider: u.provider, model: u.model, calls: count(), input: sum(u.inputTokens), output: sum(u.outputTokens), cost: sum(u.costInr) })
    .from(u).where(eq(u.candidateId, candidateId)).groupBy(u.feature, u.provider, u.model);
  const [{ emails } = { emails: 0 }] = await db.select({ emails: count() }).from(schema.outreach).where(eq(schema.outreach.candidateId, candidateId));
  const byFeature = rows.map((r) => ({ feature: r.feature, provider: r.provider, model: r.model, calls: r.calls, inputTokens: Number(r.input ?? 0), outputTokens: Number(r.output ?? 0), cost: Number(r.cost ?? 0) }));
  const total = (f: (r: (typeof byFeature)[number]) => number, only = byFeature) => only.reduce((a, r) => a + f(r), 0);
  const paid = (r: (typeof byFeature)[number]) => paidCostInr(r.model, r.inputTokens, r.outputTokens) ?? 0;
  const writing = byFeature.filter((r) => EMAIL_FEATURES.includes(r.feature));
  return {
    inputTokens: total((r) => r.inputTokens), outputTokens: total((r) => r.outputTokens), emails,
    costInr: total((r) => r.cost), costPerEmailInr: emails ? total((r) => r.cost, writing) / emails : 0,
    paidCostInr: total(paid), paidPerEmailInr: emails ? total(paid, writing) / emails : 0, byFeature,
  };
}
