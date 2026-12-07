import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { Candidate, Founder, Startup } from "@/db/schema";
import { Goals, type FactRef } from "@/lib/contracts";
import { candidateFactRefs, founderFactRefs, proofFactRefs, startupFactRefs } from "@/lib/facts";
import { notFound } from "@/lib/http";
import { listContacts } from "@/lib/warmpath/service";
import { resolveWeights, score, type ScoredMatch, type ScoreFounder, type ScoreStartup } from "./score";
import type { FounderCard, MatchBoard } from "./types";

const todayIso = () => new Date().toISOString().slice(0, 10);

const toScoreStartup = (s: Startup): ScoreStartup => ({
  id: s.id, name: s.name, sector: s.sector, stage: s.stage, city: s.city, remoteOk: s.remoteOk, techTags: s.techTags, ossDependencies: s.ossDependencies,
  recentSignal: s.recentSignal, recentSignalUrl: s.recentSignalUrl, recentSignalDate: s.recentSignalDate, careersLive: s.careersLive, factSources: s.factSources,
});

const toScoreFounder = (f: Founder, s: Startup, emailConfidence: number): ScoreFounder => ({
  id: f.id, fullName: f.fullName, education: f.education, priorCompanies: f.priorCompanies, communities: f.communities, factSources: f.factSources,
  emailConfidence, startup: toScoreStartup(s),
});

export interface ChosenEmail { class: "verified" | "risky" | "guess" | "invalid"; confidence: number }

/** Class and confidence of each founder's chosen address, or the best one found. Never the address. */
async function emailsFor(founderIds: string[]): Promise<Map<string, ChosenEmail>> {
  const out = new Map<string, ChosenEmail>();
  if (founderIds.length === 0) return out;
  const db = await getDb();
  const rows = await db.select({ founderId: schema.emailCandidate.founderId, class: schema.emailCandidate.class, confidence: schema.emailCandidate.confidence, chosen: schema.emailCandidate.chosen })
    .from(schema.emailCandidate).where(inArray(schema.emailCandidate.founderId, founderIds));
  const best = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const cur = best.get(r.founderId);
    if (!cur || (r.chosen && !cur.chosen) || (r.chosen === cur.chosen && r.confidence > cur.confidence)) best.set(r.founderId, r);
  }
  for (const [id, r] of best) out.set(id, { class: r.class, confidence: r.confidence });
  return out;
}

/** Reads everything needed to score, without scoring. */
export async function loadBoardData(candidate: Candidate): Promise<Omit<MatchBoard, "matches">> {
  const db = await getDb();
  const [facts, proof, rows] = await Promise.all([
    db.select().from(schema.candidateFact).where(eq(schema.candidateFact.candidateId, candidate.id)),
    db.select().from(schema.proofItem).where(eq(schema.proofItem.candidateId, candidate.id)),
    db.select({ founder: schema.founder, startup: schema.startup }).from(schema.founder).innerJoin(schema.startup, eq(schema.founder.startupId, schema.startup.id)),
  ]);
  const emails = await emailsFor(rows.map((r) => r.founder.id));
  const contacts = await listContacts(candidate.id);
  const fb = await db.select({ founderId: schema.match.founderId, feedback: schema.match.feedback }).from(schema.match).where(eq(schema.match.candidateId, candidate.id));
  const feedback: Record<string, "up" | "down"> = {};
  for (const r of fb) if (r.feedback === "up" || r.feedback === "down") feedback[r.founderId] = r.feedback;
  const goals = candidate.goals ? Goals.safeParse(candidate.goals) : null;

  const refs: Record<string, FactRef> = {};
  const put = (xs: FactRef[]) => xs.forEach((r) => { refs[r.id] = r; });
  put(candidateFactRefs(facts, { includeUnconfirmed: true }));
  put(proofFactRefs(proof));
  const cards: Record<string, FounderCard> = {};
  for (const { founder: f, startup: s } of rows) {
    put(founderFactRefs(f, s));
    put(startupFactRefs(s));
    const e = emails.get(f.id);
    cards[f.id] = {
      id: f.id, fullName: f.fullName, role: f.role, startupId: s.id, startupName: s.name, oneLiner: s.oneLiner, stage: s.stage, city: s.city,
      emailClass: e?.class ?? null, emailConfidence: e?.confidence ?? null,
    };
  }
  return {
    today: todayIso(),
    weights: resolveWeights(candidate.weights),
    candidate: {
      facts: facts.map((f) => ({ id: f.id, kind: f.kind, value: f.value, normalizedValue: f.normalizedValue })),
      proof: proof.map((p) => ({ id: p.id, targetRepo: p.targetRepo, skills: p.skills })),
      goals: goals?.success ? goals.data : null,
    },
    founders: rows.map((r) => toScoreFounder(r.founder, r.startup, emails.get(r.founder.id)?.confidence ?? 0)),
    cards, refs,
    hasFacts: facts.length > 0 || proof.length > 0,
    feedback, contacts, candidateName: candidate.fullName,
  };
}

/** Saves scores, ranks and reasons. A thumbs-up or down already on a row is left alone. */
export async function storeMatches(candidateId: string, matches: ScoredMatch[]) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const ids = matches.map((m) => m.founderId);
    await tx.delete(schema.match).where(ids.length > 0
      ? and(eq(schema.match.candidateId, candidateId), notInArray(schema.match.founderId, ids))
      : eq(schema.match.candidateId, candidateId));
    if (matches.length === 0) return;
    const computedAt = new Date();
    await tx.insert(schema.match)
      .values(matches.map((m) => ({ candidateId, founderId: m.founderId, score: m.score, components: m.reasons, rank: m.rank, computedAt })))
      .onConflictDoUpdate({
        target: [schema.match.candidateId, schema.match.founderId],
        set: { score: sql`excluded.score`, components: sql`excluded.components`, rank: sql`excluded.rank`, computedAt },
      });
  });
}

export async function getMatchBoard(candidate: Candidate, opts: { persist?: boolean; excludeDeadCareers?: boolean } = {}): Promise<MatchBoard> {
  const data = await loadBoardData(candidate);
  const matches = score(data.candidate, data.founders, data.weights, { today: data.today, excludeDeadCareers: opts.excludeDeadCareers });
  if (opts.persist !== false) await storeMatches(candidate.id, matches);
  return { ...data, matches };
}

export async function getRankedMatches(candidate: Candidate): Promise<ScoredMatch[]> {
  return (await getMatchBoard(candidate)).matches;
}

/** One founder's result, ranked among all. 404 if the founder does not exist. */
export async function getMatch(candidate: Candidate, founderId: string): Promise<ScoredMatch> {
  const { matches } = await getMatchBoard(candidate, { persist: false });
  const m = matches.find((x) => x.founderId === founderId);
  if (!m) throw notFound("Founder not found");
  return m;
}

export interface FounderProfile {
  founder: { id: string; fullName: string; role: string | null; linkedinUrl: string | null; xHandle: string | null; publicWritingUrl: string | null };
  startup: { id: string; name: string; website: string | null; careersUrl: string | null; careersLive: boolean | null; sector: string | null; stage: string | null; city: string | null; techTags: string[]; oneLiner: string | null };
  /** Only facts that have a source. */
  founderFacts: FactRef[];
  startupFacts: FactRef[];
  /** Your own facts and proof that appear in a reason. */
  yourFacts: FactRef[];
  email: { class: "verified" | "risky" | "guess" | "invalid"; confidence: number } | null;
  /** For warm paths. */
  rawFounder: { fullName: string; role: string | null; education: string[]; priorCompanies: string[]; communities: string[]; factSources: Record<string, string> };
  /** Facts the reasons cite, by id. */
  refs: Record<string, FactRef>;
  match: ScoredMatch;
}

export async function getFounderProfile(candidate: Candidate, founderId: string): Promise<FounderProfile> {
  const db = await getDb();
  const [row] = await db.select({ founder: schema.founder, startup: schema.startup }).from(schema.founder)
    .innerJoin(schema.startup, eq(schema.founder.startupId, schema.startup.id)).where(eq(schema.founder.id, founderId)).limit(1);
  if (!row) throw notFound("Founder not found");
  const { founder: f, startup: s } = row;
  const board = await getMatchBoard(candidate, { persist: false });
  const match = board.matches.find((m) => m.founderId === f.id);
  if (!match) throw notFound("Founder not found");
  const cited = new Set(match.reasons.flatMap((r) => r.factIds));
  const email = (await emailsFor([f.id])).get(f.id) ?? null;
  return {
    founder: { id: f.id, fullName: f.fullName, role: f.role, linkedinUrl: f.linkedinUrl, xHandle: f.xHandle, publicWritingUrl: f.publicWritingUrl },
    startup: { id: s.id, name: s.name, website: s.website, careersUrl: s.careersUrl, careersLive: s.careersLive, sector: s.sector, stage: s.stage, city: s.city, techTags: s.techTags, oneLiner: s.oneLiner },
    founderFacts: founderFactRefs(f, s).filter((r) => r.sourceUrl),
    startupFacts: startupFactRefs(s).filter((r) => r.sourceUrl),
    yourFacts: [...cited].map((id) => board.refs[id]).filter((r): r is FactRef => Boolean(r) && (r!.owner === "candidate" || r!.owner === "proof")),
    email, match, refs: board.refs,
    rawFounder: { fullName: f.fullName, role: f.role, education: f.education, priorCompanies: f.priorCompanies, communities: f.communities, factSources: f.factSources },
  };
}

/** Thumbs up or down; null clears it. Creates the row if the list has not stored it yet. */
export async function setFeedback(candidateId: string, founderId: string, feedback: "up" | "down" | null) {
  const db = await getDb();
  const [f] = await db.select({ id: schema.founder.id }).from(schema.founder).where(eq(schema.founder.id, founderId)).limit(1);
  if (!f) throw notFound("Founder not found");
  await db.insert(schema.match).values({ candidateId, founderId, score: 0, components: [], rank: 0, feedback })
    .onConflictDoUpdate({ target: [schema.match.candidateId, schema.match.founderId], set: { feedback } });
}
