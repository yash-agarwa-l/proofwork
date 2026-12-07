import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { Candidate, Outreach, ProofPage, Startup } from "@/db/schema";
import type { ProofKind } from "@/lib/contracts";
import { key, normalize, sourceOf } from "@/lib/facts";
import { SECTOR_LABEL } from "@/lib/labels";

/** Everything a founder may see. It holds no founder fields: the founder row is never read. */
export interface ProofPageData {
  slug: string;
  candidate: { name: string; headline: string | null; storyLine: string | null; email: string | null; isSample: boolean };
  startupName: string;
  items: Array<{ id: string; title: string; kind: ProofKind; summary: string; metric: string | null; skills: string[]; url: string | null }>;
  inCommon: string[];
  why: string | null;
}

export interface LivePage { page: ProofPage; outreach: Pick<Outreach, "id" | "status" | "candidateId"> }

const SLUG = /^[A-Za-z0-9_-]{6,40}$/;

/** The page when it exists, is not revoked and has not expired. Unknown, revoked and expired are all null. */
export async function getLivePage(slug: string, now = new Date()): Promise<LivePage | null> {
  if (!SLUG.test(slug)) return null;
  const db = await getDb();
  const [row] = await db.select({ page: schema.proofPage, outreach: { id: schema.outreach.id, status: schema.outreach.status, candidateId: schema.outreach.candidateId } })
    .from(schema.proofPage).innerJoin(schema.outreach, eq(schema.outreach.id, schema.proofPage.outreachId))
    .where(eq(schema.proofPage.slug, slug)).limit(1);
  if (!row || row.page.revoked || row.page.expiresAt.getTime() <= now.getTime()) return null;
  return row;
}

const httpUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : null);
const list = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const stripDot = (s: string) => s.trim().replace(/[.\s]+$/, "");

export function buildCommon(args: {
  candidate: Pick<Candidate, "goals">;
  startup: Startup;
  skills: string[];
  items: ProofPageData["items"];
  repos: Array<string | null>;
}): { inCommon: string[]; why: string | null } {
  const { startup, candidate } = args;
  const inCommon: string[] = [];
  const mine = new Set(args.skills.map((s) => key(normalize("skill", s))));
  const stack = startup.techTags.filter((t, i) => sourceOf(startup, "tech_tags", i) && mine.has(key(normalize("skill", t))));
  if (stack.length > 0) inCommon.push(`I work with ${list(stack)}, which ${startup.name} uses.`);

  const deps = startup.ossDependencies.filter((d, i) => sourceOf(startup, "oss_dependencies", i));
  const depKeys = new Map(deps.map((d) => [key(d), d]));
  args.items.forEach((item, i) => {
    const repo = args.repos[i];
    const hit = repo ? depKeys.get(key(repo)) : undefined;
    if (hit) inCommon.push(`I have worked on ${hit}, which ${startup.name} depends on: ${item.title}.`);
  });

  const sectorOk = Boolean(startup.sector && sourceOf(startup, "sector") && candidate.goals?.domains.some((d) => d === startup.sector));
  if (sectorOk && startup.sector) {
    const label = SECTOR_LABEL[startup.sector as keyof typeof SECTOR_LABEL] ?? startup.sector;
    inCommon.push(`I want to work in ${label.toLowerCase()}, which is where ${startup.name} is.`);
  }

  // Never the researcher's seed text. Only the candidate's goals and the startup's sourced facts.
  let why: string | null = null;
  if (inCommon.length > 0) {
    const parts: string[] = [];
    if (startup.oneLiner && sourceOf(startup, "one_liner")) parts.push(`I want to work on what ${startup.name} is building: ${stripDot(startup.oneLiner)}.`);
    const roles = candidate.goals?.roles.filter(Boolean) ?? [];
    if (roles.length > 0) parts.push(`I am looking for ${list(roles)} work.`);
    const learn = candidate.goals?.wantToLearn?.trim();
    if (learn) parts.push(`What I want to learn: ${stripDot(learn)}.`);
    if (parts.length > 0) why = parts.join(" ");
  }
  return { inCommon, why };
}

export async function loadProofPage(slug: string, now = new Date()): Promise<ProofPageData | null> {
  const live = await getLivePage(slug, now);
  if (!live) return null;
  const { page } = live;
  const db = await getDb();
  const [candidate] = await db.select().from(schema.candidate).where(eq(schema.candidate.id, page.candidateId));
  const [startup] = await db.select().from(schema.startup).where(eq(schema.startup.id, page.startupId));
  if (!candidate || !startup) return null;
  const rows = page.proofItemIds.length === 0 ? [] : await db.select().from(schema.proofItem)
    .where(and(eq(schema.proofItem.candidateId, candidate.id), eq(schema.proofItem.verified, true), inArray(schema.proofItem.id, page.proofItemIds)));
  const ordered = page.proofItemIds.map((id) => rows.find((r) => r.id === id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
  const facts = await db.select().from(schema.candidateFact)
    .where(and(eq(schema.candidateFact.candidateId, candidate.id), eq(schema.candidateFact.userConfirmed, true), eq(schema.candidateFact.kind, "skill")));
  const items = ordered.map((p) => ({ id: p.id, title: p.title, kind: p.kind, summary: p.summary, metric: p.metric, skills: p.skills, url: httpUrl(p.url) }));
  const skills = [...facts.map((f) => f.normalizedValue ?? f.value), ...ordered.flatMap((p) => p.skills)];
  const { inCommon, why } = buildCommon({ candidate, startup, skills, items, repos: ordered.map((p) => p.targetRepo) });
  return {
    slug,
    candidate: { name: candidate.fullName, headline: candidate.headline, storyLine: candidate.storyLine, email: candidate.email, isSample: candidate.isSample },
    startupName: startup.name,
    items, inCommon, why,
  };
}
