import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db/client";

/** Everything a visitor stored, removed in one step. Usage rows stay, without a link to the person. */
export async function deleteCandidate(candidateId: string) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.delete(schema.candidate).where(eq(schema.candidate.id, candidateId));
    await tx.insert(schema.auditLog).values({ actor: "visitor", action: "delete_all_data", entity: "candidate", entityId: candidateId });
  });
}

/** Also suppresses the founder's known addresses, so a later import cannot lead to an email. */
export async function deleteFounder(founderId: string): Promise<boolean> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const emails = await tx.select({ a: schema.emailCandidate.address }).from(schema.emailCandidate).where(and(eq(schema.emailCandidate.founderId, founderId), inArray(schema.emailCandidate.class, ["verified", "risky", "guess"])));
    const gone = await tx.delete(schema.founder).where(eq(schema.founder.id, founderId)).returning({ id: schema.founder.id });
    if (gone.length === 0) return false;
    if (emails.length) await tx.insert(schema.suppression).values(emails.map((e) => ({ value: e.a.toLowerCase(), kind: "email", reason: "Founder deleted" }))).onConflictDoNothing();
    await tx.insert(schema.auditLog).values({ actor: "owner", action: "delete_founder", entity: "founder", entityId: founderId });
    return true;
  });
}
