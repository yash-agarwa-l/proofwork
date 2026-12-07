import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { Candidate, Founder, FollowUp, Outreach, ProofItem, Startup } from "@/db/schema";
import type { FactRef, GroundingReport, LintReport, Sentence } from "@/lib/contracts";
import { canSend } from "@/lib/compose/service";
import { loadKnownEntities } from "@/lib/compose/known";
import { renderBody } from "@/lib/compose/render";
import { proofFactRefs, startupFactRefs } from "@/lib/facts";
import { checkGrounding } from "@/lib/grounding/check";
import { HttpError, notFound } from "@/lib/http";
import { lintDraft } from "@/lib/lint";
import { suppressionKeys } from "@/lib/mail/gates";
import { ensureProofPage, proofUrl } from "@/lib/tracking/proof-page";
import { buildFollowUpSentences, followUpProblems } from "./draft";
import { dueAt, findNewThing, isDue, MAX_FOLLOW_UPS, type NewThing } from "./rules";

type Db = Awaited<ReturnType<typeof getDb>>;

export interface Loaded {
  row: Outreach; founder: Founder; startup: Startup; candidate: Candidate; proofItems: ProofItem[]; followUps: FollowUp[];
  suppressed: boolean;
}

export async function loadForFollowUp(db: Db, outreachId: string, candidateId?: string): Promise<Loaded | null> {
  const [r] = await db.select({ row: schema.outreach, founder: schema.founder, startup: schema.startup, candidate: schema.candidate }).from(schema.outreach)
    .innerJoin(schema.founder, eq(schema.founder.id, schema.outreach.founderId))
    .innerJoin(schema.startup, eq(schema.startup.id, schema.founder.startupId))
    .innerJoin(schema.candidate, eq(schema.candidate.id, schema.outreach.candidateId))
    .where(candidateId ? and(eq(schema.outreach.id, outreachId), eq(schema.outreach.candidateId, candidateId)) : eq(schema.outreach.id, outreachId));
  if (!r) return null;
  const [proofItems, followUps] = await Promise.all([
    db.select().from(schema.proofItem).where(eq(schema.proofItem.candidateId, r.row.candidateId)),
    db.select().from(schema.followUp).where(eq(schema.followUp.outreachId, outreachId)).orderBy(asc(schema.followUp.number)),
  ]);
  let suppressed = false;
  if (r.row.toAddress) {
    const hits = await db.select({ v: schema.suppression.value }).from(schema.suppression)
      .where(inArray(schema.suppression.value, suppressionKeys(r.row.toAddress)));
    suppressed = hits.length > 0;
  }
  return { ...r, proofItems, followUps, suppressed };
}

export type FollowUpState =
  | { kind: "none"; why: string }
  | { kind: "waiting"; number: 1 | 2; dueAt: Date }
  | { kind: "nothing_new"; number: 1 | 2; dueAt: Date | null }
  | { kind: "ready"; number: 1 | 2; thing: NewThing; dueAt: Date }
  | { kind: "drafted"; number: 1 | 2 };

/** What to show for one email. Pure given its rows and `now`. */
export function followUpState(l: Loaded, now: Date): FollowUpState {
  const { row, followUps } = l;
  if (!["sent", "viewed"].includes(row.status) || !row.sentAt) return { kind: "none", why: "Follow-ups start after an email is sent." };
  if (row.replyClass || row.replySnippet) return { kind: "none", why: "They replied." };
  if (l.suppressed) return { kind: "none", why: "This founder or company asked not to be contacted." };
  if (followUps.length >= MAX_FOLLOW_UPS && followUps.every((f) => f.status === "sent")) return { kind: "none", why: "Both follow-ups are sent." };
  const open = followUps.find((f) => f.status !== "sent");
  if (open) return { kind: "drafted", number: open.number as 1 | 2 };
  const number = (followUps.length + 1) as 1 | 2;
  const due = dueAt(row.sentAt, number);
  const last = followUps.at(-1)?.sentAt ?? row.sentAt;
  const thing = findNewThing({
    lastEmailAt: last, proofItems: l.proofItems, startup: l.startup,
  });
  if (!isDue(row.sentAt, number, now) || (number === 2 && !followUps[0]?.sentAt)) return { kind: "waiting", number, dueAt: due };
  return thing ? { kind: "ready", number, thing, dueAt: due } : { kind: "nothing_new", number, dueAt: due };
}

export interface FollowUpView {
  id: string; number: number; status: string; reason: string; sentences: Sentence[]; body: string; subject: string;
  grounding: GroundingReport; lint: LintReport; problems: string[]; canSend: boolean; sentAt: string | null;
}

async function checks(l: Loaded, sentences: Sentence[], slug: string | null) {
  const known = await loadKnownEntities(l.candidate.id);
  const facts: FactRef[] = [...proofFactRefs(l.proofItems.filter((p) => p.verified)), ...startupFactRefs(l.startup)];
  const body = renderBody(sentences, { candidateName: l.candidate.fullName, proofUrl: slug ? proofUrl(slug) : null });
  const grounding = checkGrounding({
    sentences, facts, knownEntities: known,
    context: { founderName: l.founder.fullName, startupName: l.startup.name, candidateName: l.candidate.fullName },
  });
  const lint = lintDraft({ subject: l.row.subject, sentences, body, founderFirstName: l.founder.firstName, startupName: l.startup.name });
  const own = followUpProblems(sentences);
  const verdict = canSend({ lint, grounding, sentences });
  const problems = [...verdict.problems, ...own];
  return { body, grounding, lint, problems, canSend: problems.length === 0 };
}

export const subjectOf = (l: Pick<Loaded, "row">) => (/^re:/i.test(l.row.subject) ? l.row.subject : `Re: ${l.row.subject}`);

export async function viewOf(l: Loaded, f: FollowUp, slug: string | null): Promise<FollowUpView> {
  const c = await checks(l, f.sentences, slug);
  return { id: f.id, number: f.number, status: f.status, reason: f.reason, sentences: f.sentences, subject: subjectOf(l), sentAt: f.sentAt?.toISOString() ?? null, ...c };
}

async function insertDraft(db: Db, l: Loaded, number: number, thing: NewThing, manualText?: string): Promise<FollowUp | null> {
  const proof = thing.kind === "proof" ? l.proofItems.find((p) => p.id === thing.proofItemId) : null;
  const sentences = buildFollowUpSentences({ thing, ctx: { founderFirstName: l.founder.firstName, startupName: l.startup.name }, proof, startup: l.startup, manualText });
  const page = await ensureProofPage(l.candidate.id, l.row.id);
  const body = renderBody(sentences, { candidateName: l.candidate.fullName, proofUrl: proofUrl(page.slug) });
  const [row] = await db.insert(schema.followUp).values({ outreachId: l.row.id, number, reason: thing.reason, sentences, body })
    .onConflictDoNothing({ target: [schema.followUp.outreachId, schema.followUp.number] }).returning();
  return row ?? null;
}

/**
 * Creates the follow-up drafts that are due at `now`. Called by the scheduled job. Never sends.
 * A draft is made only when there is something new to say.
 */
export async function suggestFollowUps(now: Date = new Date()): Promise<{ created: number }> {
  const db = await getDb();
  const candidates = await db.select({ id: schema.outreach.id }).from(schema.outreach)
    .where(inArray(schema.outreach.status, ["sent", "viewed"]));
  let created = 0;
  for (const { id } of candidates) {
    const l = await loadForFollowUp(db, id);
    if (!l) continue;
    const s = followUpState(l, now);
    if (s.kind !== "ready") continue;
    if (await insertDraft(db, l, s.number, s.thing)) created++;
  }
  return { created };
}

export async function getFollowUps(candidate: Candidate, outreachId: string, now = new Date()) {
  const db = await getDb();
  const l = await loadForFollowUp(db, outreachId, candidate.id);
  if (!l) throw notFound();
  const slug = (await ensureProofPage(candidate.id, outreachId).catch(() => null))?.slug ?? null;
  return { state: followUpState(l, now), drafts: await Promise.all(l.followUps.map((f) => viewOf(l, f, slug))) };
}

/** A draft from what is new, or, with `manualText`, from what the user writes. A manual draft is allowed at any time after sending. */
export async function createFollowUp(candidate: Candidate, outreachId: string, opts: { manualText?: string; now?: Date } = {}) {
  const db = await getDb();
  const l = await loadForFollowUp(db, outreachId, candidate.id);
  if (!l) throw notFound();
  const now = opts.now ?? new Date();
  const s = followUpState(l, now);
  if (s.kind === "none") throw new HttpError(409, s.why, "no_follow_up");
  if (s.kind === "drafted") throw new HttpError(409, "There is already a follow-up draft to finish.", "already_drafted");
  const number = s.number;
  if (number === 2 && !l.followUps[0]?.sentAt) throw new HttpError(409, "Send the first follow-up before the second.", "not_yet");
  let thing: NewThing;
  if (opts.manualText?.trim()) {
    thing = { kind: "manual", reason: "Written by you" };
  } else if (s.kind === "ready") thing = s.thing;
  else if (s.kind === "waiting") throw new HttpError(409, "It is too soon for the next follow-up.", "not_due");
  else throw new HttpError(409, "Nothing new to say yet. Write what is new yourself to override.", "nothing_new");
  const created = await insertDraft(db, l, number, thing, opts.manualText);
  if (!created) throw new HttpError(409, "There is already a follow-up draft to finish.", "already_drafted");
  const fresh = await loadForFollowUp(db, outreachId, candidate.id);
  const slug = (await ensureProofPage(candidate.id, outreachId)).slug;
  return viewOf(fresh!, created, slug);
}

/** Edits sentence texts of a draft. An edited body sentence becomes the candidate's own words. */
export async function saveFollowUp(candidate: Candidate, outreachId: string, number: number, texts: string[]) {
  const db = await getDb();
  const l = await loadForFollowUp(db, outreachId, candidate.id);
  if (!l) throw notFound();
  const f = l.followUps.find((x) => x.number === number);
  if (!f) throw notFound();
  if (f.status !== "draft") throw new HttpError(409, "This follow-up was already sent, so it cannot be changed.", "not_editable");
  if (texts.length !== f.sentences.length) throw new HttpError(400, "Edit the sentences without adding or removing any.", "invalid_input");
  const sentences = f.sentences.map((s, i) => {
    const text = texts[i]!.trim();
    if (text === s.text) return s;
    if (text === "") throw new HttpError(400, "A sentence cannot be empty.", "invalid_input");
    // Rewritten text is the candidate's own words. Its names and numbers are still checked against the facts it had.
    return { ...s, text, kind: s.kind === "body" ? ("opinion" as const) : s.kind };
  });
  const slug = (await ensureProofPage(candidate.id, outreachId)).slug;
  const body = renderBody(sentences, { candidateName: candidate.fullName, proofUrl: proofUrl(slug) });
  const [row] = await db.update(schema.followUp).set({ sentences, body })
    .where(and(eq(schema.followUp.id, f.id), eq(schema.followUp.status, "draft"))).returning();
  if (!row) throw new HttpError(409, "This follow-up was already sent, so it cannot be changed.", "not_editable");
  return viewOf({ ...l, followUps: l.followUps.map((x) => (x.id === row.id ? row : x)) }, row, slug);
}
