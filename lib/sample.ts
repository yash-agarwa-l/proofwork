import { eq } from "drizzle-orm";
import sample from "@/data/seed/sample-profile.json";
import { getDb, schema } from "@/db/client";
import { FactKind, Goals, ProofItemInput } from "./contracts";
import { normalize } from "./facts";

/** Copies the sample profile into one visitor's empty candidate. */
export async function fillWithSample(candidateId: string) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.update(schema.candidate).set({
      isSample: true, fullName: sample.fullName, email: sample.email, headline: sample.headline, storyLine: sample.storyLine, goals: Goals.parse(sample.goals),
    }).where(eq(schema.candidate.id, candidateId));
    await tx.insert(schema.candidateFact).values(sample.facts.map((f) => {
      const kind = FactKind.parse(f.kind);
      return { candidateId, kind, value: f.value, normalizedValue: normalize(kind, f.value), source: "form" as const, userConfirmed: true };
    }));
    await tx.insert(schema.proofItem).values(sample.proof.map((p) => ({ ...ProofItemInput.parse(p), candidateId, verified: true })));
  });
}
