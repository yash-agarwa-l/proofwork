import { expect, it } from "vitest";
import { candidate, outreach, proofItem } from "@/db/schema";
import { ensureProofPage } from "@/lib/tracking/proof-page";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();

it("makes one page per outreach, with reachable proof only, for its own candidate", async () => {
  const d = await seedBasic(t.db);
  await t.db.insert(proofItem).values({ candidateId: d.candidate.id, kind: "repo", title: "Dead link", url: "https://dead.example", skills: ["Kotlin", "React"], verified: false });
  const [o] = await t.db.insert(outreach).values({ candidateId: d.candidate.id, founderId: d.founder.id, mode: "advice" }).returning();
  const [a, b] = [await ensureProofPage(d.candidate.id, o!.id), await ensureProofPage(d.candidate.id, o!.id)];
  expect(a.slug).toBe(b.slug);
  expect(a.slug).toHaveLength(10);
  expect(a.proofItemIds).toEqual([d.proof[0]!.id]);
  const [other] = await t.db.insert(candidate).values({ fullName: "Other" }).returning();
  await expect(ensureProofPage(other!.id, o!.id)).rejects.toThrow();
});
