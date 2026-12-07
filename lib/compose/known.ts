import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { dictionary } from "@/lib/facts";

/**
 * Every name a draft must not mention without a source: all startups and founders, founders' schools, employers and
 * communities, this candidate's own facts (confirmed or not) and proof titles, and every alias in data/aliases.
 * Other visitors' data is never read; startups and founders are shared reference data.
 */
export async function loadKnownEntities(candidateId: string): Promise<string[]> {
  const db = await getDb();
  const [startups, founders, facts, proof] = await Promise.all([
    db.select({ name: schema.startup.name }).from(schema.startup),
    db.select({ f: schema.founder }).from(schema.founder),
    db.select().from(schema.candidateFact).where(eq(schema.candidateFact.candidateId, candidateId)),
    db.select({ title: schema.proofItem.title }).from(schema.proofItem).where(eq(schema.proofItem.candidateId, candidateId)),
  ]);
  const out = new Set<string>();
  startups.forEach((s) => out.add(s.name));
  for (const { f } of founders) {
    // A one-word name could be an ordinary word, so only full names are listed; single names are still caught as capitalised words.
    if (/\s/.test(f.fullName.trim())) out.add(f.fullName);
    [...f.education, ...f.priorCompanies, ...f.communities].forEach((v) => out.add(v));
  }
  for (const f of facts) {
    if (f.kind === "education" || f.kind === "company" || f.kind === "community") {
      out.add(f.value);
      if (f.normalizedValue) out.add(f.normalizedValue);
    }
  }
  proof.forEach((p) => out.add(p.title));
  for (const kind of ["education", "company", "community"] as const) {
    for (const [alias, canonical] of dictionary(kind)) { out.add(alias); out.add(canonical); }
  }
  return [...out].map((s) => s.trim()).filter(Boolean);
}
