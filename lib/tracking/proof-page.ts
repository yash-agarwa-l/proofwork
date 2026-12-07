import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb, schema } from "@/db/client";
import type { ProofItem, ProofPage, Startup } from "@/db/schema";
import { getEnv } from "@/lib/env";
import { key, normalize } from "@/lib/facts";

const MAX_ITEMS = 3;

/** Reachable proof only, most shared skills with the startup first, then newest. */
export function pickProof(items: ProofItem[], startup: Pick<Startup, "techTags" | "ossDependencies">): ProofItem[] {
  const tags = new Set(startup.techTags.map((t) => key(normalize("skill", t))));
  const deps = new Set(startup.ossDependencies.map(key));
  const score = (p: ProofItem) =>
    p.skills.filter((s) => tags.has(key(normalize("skill", s)))).length + (p.targetRepo && deps.has(key(p.targetRepo)) ? 5 : 0);
  return items.filter((p) => p.verified)
    .sort((a, b) => score(b) - score(a) || b.createdAt.getTime() - a.createdAt.getTime() || a.title.localeCompare(b.title))
    .slice(0, MAX_ITEMS);
}

export const proofUrl = (slug: string) => `${getEnv().APP_BASE_URL.replace(/\/$/, "")}/p/${slug}`;

/** One page per outreach. Returns the existing page when there is one. */
export async function ensureProofPage(candidateId: string, outreachId: string): Promise<ProofPage> {
  const db = await getDb();
  const [row] = await db.select({ startup: schema.startup }).from(schema.outreach)
    .innerJoin(schema.founder, eq(schema.founder.id, schema.outreach.founderId))
    .innerJoin(schema.startup, eq(schema.startup.id, schema.founder.startupId))
    .where(and(eq(schema.outreach.id, outreachId), eq(schema.outreach.candidateId, candidateId)));
  if (!row) throw new Error("Outreach not found for this candidate");
  const items = await db.select().from(schema.proofItem).where(eq(schema.proofItem.candidateId, candidateId));
  await db.insert(schema.proofPage).values({
    slug: nanoid(10), outreachId, candidateId, startupId: row.startup.id,
    proofItemIds: pickProof(items, row.startup).map((p) => p.id),
    expiresAt: new Date(Date.now() + getEnv().PROOF_PAGE_TTL_DAYS * 86_400_000),
  }).onConflictDoNothing({ target: schema.proofPage.outreachId });
  const [page] = await db.select().from(schema.proofPage).where(eq(schema.proofPage.outreachId, outreachId));
  return page!;
}
