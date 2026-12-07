import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import type { Candidate } from "@/db/schema";
import { loadKnownEntities } from "@/lib/compose/known";
import type { FactRef, Sentence } from "@/lib/contracts";
import { candidateFactRefs, proofFactRefs } from "@/lib/facts";
import { checkGrounding } from "@/lib/grounding/check";
import { HttpError, notFound } from "@/lib/http";
import { complete } from "@/lib/llm";
import { getFounderProfile } from "@/lib/matching/service";

export const QUESTION_COUNT = 5;

export interface PrepQuestion { question: string; answeredBy: FactRef[] }
export interface PrepBrief {
  outreachId: string;
  founderName: string;
  startup: { name: string; summary: FactRef[]; news: FactRef[] };
  founderBackground: FactRef[];
  inCommon: Array<{ text: string; sources: FactRef[] }>;
  proofShared: Array<{ title: string; url: string }>;
  questions: PrepQuestion[];
  provider: string;
}

const QuestionsOut = z.object({ questions: z.array(z.object({ question: z.string().min(5).max(200), factIds: z.array(z.string()).max(6) })).max(10) });

type Raw = { question: string; factIds: string[] };

const stripDot = (s: string) => s.trim().replace(/[.\s]+$/, "");

/** Plain questions built from the candidate's own facts. Deterministic. */
export function fallbackQuestions(args: { startupName: string; mine: FactRef[]; proof: FactRef[]; contextId: string | null }): Raw[] {
  const ctx = args.contextId ? [args.contextId] : [];
  const out: Raw[] = [];
  const title = (f: FactRef) => f.text.split(". ")[0] ?? f.text;
  for (const p of args.proof.slice(0, 2)) out.push({ question: `Walk me through ${stripDot(title(p))}. What was hard about it?`, factIds: [p.id] });
  const skill = args.mine.find((f) => f.text.startsWith("Works with "));
  if (skill) out.push({ question: `Where have you used ${stripDot(skill.text.slice("Works with ".length))}?`, factIds: [skill.id] });
  const company = args.mine.find((f) => f.text.startsWith("Worked at "));
  if (company) out.push({ question: `What did you do at ${stripDot(company.text.slice("Worked at ".length))}?`, factIds: [company.id] });
  if (ctx.length > 0) {
    out.push({ question: `What interests you about ${args.startupName}?`, factIds: [...ctx, ...[args.proof[0], args.mine[0]].filter((f): f is FactRef => Boolean(f)).map((f) => f.id)] });
    out.push({ question: `What would you want to build at ${args.startupName} first?`, factIds: [...ctx, ...args.proof.slice(0, 1).map((f) => f.id)] });
  }
  return out;
}

/** Keeps a question only when it passes the same grounding check as an email, with its cited facts. */
export function groundedQuestions(args: {
  raw: Raw[]; facts: FactRef[]; known: string[]; startupName: string; founderName: string; candidateName: string; answers: Set<string>;
}): PrepQuestion[] {
  const byId = new Map(args.facts.map((f) => [f.id, f]));
  const out: PrepQuestion[] = [];
  const seen = new Set<string>();
  for (const q of args.raw) {
    const ids = [...new Set(q.factIds)].filter((id) => byId.has(id));
    // A question needs at least one fact of the candidate's that answers it.
    const answeredBy = ids.filter((id) => args.answers.has(id));
    if (answeredBy.length === 0 || seen.has(q.question.toLowerCase())) continue;
    const s: Sentence = { text: q.question, kind: "body", factIds: ids };
    const report = checkGrounding({
      sentences: [s], facts: args.facts, knownEntities: args.known,
      context: { startupName: args.startupName, founderName: args.founderName, candidateName: args.candidateName },
    });
    if (report.length > 0) continue;
    seen.add(q.question.toLowerCase());
    out.push({ question: q.question, answeredBy: answeredBy.map((id) => byId.get(id)!) });
  }
  return out;
}

/** The brief for an email that got a reply. Only sourced facts are shown. */
export async function buildPrepBrief(candidate: Candidate, outreachId: string): Promise<PrepBrief> {
  const db = await getDb();
  const [row] = await db.select().from(schema.outreach).where(and(eq(schema.outreach.id, outreachId), eq(schema.outreach.candidateId, candidate.id)));
  if (!row) throw notFound();
  if (row.status !== "replied" && row.status !== "meeting") throw new HttpError(409, "A prep brief is available once they have replied.", "not_replied");
  const profile = await getFounderProfile(candidate, row.founderId);
  const [facts, proofItems, page, known] = await Promise.all([
    db.select().from(schema.candidateFact).where(eq(schema.candidateFact.candidateId, candidate.id)),
    db.select().from(schema.proofItem).where(and(eq(schema.proofItem.candidateId, candidate.id), eq(schema.proofItem.verified, true))),
    db.select().from(schema.proofPage).where(eq(schema.proofPage.outreachId, outreachId)),
    loadKnownEntities(candidate.id),
  ]);
  const shownIds = page[0]?.proofItemIds ?? [];
  const shown = shownIds.length ? await db.select().from(schema.proofItem).where(inArray(schema.proofItem.id, shownIds)) : [];
  const mine = candidateFactRefs(facts);
  const proof = proofFactRefs(proofItems);
  const startupFacts = profile.startupFacts;
  const news = startupFacts.filter((f) => f.id.endsWith(":recent_signal"));
  const summary = startupFacts.filter((f) => !f.id.endsWith(":recent_signal")).slice(0, 5);
  const context = startupFacts.find((f) => f.id.includes(":one_liner")) ?? startupFacts[0] ?? null;
  const allFacts = [...mine, ...proof, ...startupFacts, ...profile.founderFacts];
  const answers = new Set([...mine, ...proof].map((f) => f.id));
  const startupName = profile.startup.name;
  const base = { facts: allFacts, known, startupName, founderName: profile.founder.fullName, candidateName: candidate.fullName, answers };

  const fallback = () => ({ questions: fallbackQuestions({ startupName, mine, proof, contextId: context?.id ?? null }) });
  const system = "You prepare a candidate for a first call with a startup founder. Write likely questions the founder will ask. For each, list the ids of the candidate's facts that answer it, and one startup fact id for context. Use only the facts given. Do not name any person, school or company that is not in the facts.";
  const user = JSON.stringify({ startup: startupName, candidateFacts: [...mine, ...proof].map(({ id, text }) => ({ id, text })), startupFacts: startupFacts.map(({ id, text }) => ({ id, text })), count: QUESTION_COUNT });
  const done = await complete({ feature: "prep_brief", system, user, schema: QuestionsOut, fallback, candidateId: candidate.id });

  let questions = groundedQuestions({ ...base, raw: done.data.questions });
  if (questions.length < QUESTION_COUNT) {
    const extra = groundedQuestions({ ...base, raw: fallback().questions }).filter((q) => !questions.some((x) => x.question === q.question));
    questions = [...questions, ...extra];
  }
  const refs = profile.refs;
  return {
    outreachId, founderName: profile.founder.fullName,
    startup: { name: startupName, summary, news },
    founderBackground: profile.founderFacts.filter((f) => !f.id.endsWith(":name")),
    inCommon: profile.match.reasons.map((r) => ({ text: r.text, sources: r.factIds.map((id) => refs[id]).filter((f): f is FactRef => Boolean(f?.sourceUrl)) })),
    proofShared: shown.filter((p) => p.verified).map((p) => ({ title: p.title, url: p.url })),
    questions: questions.slice(0, QUESTION_COUNT),
    provider: done.usage.provider,
  };
}
