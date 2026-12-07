import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import type { Candidate, Founder, Outreach, Startup } from "@/db/schema";
import {
  type ComposeInput, type FactRef, type GroundingReport, type LintReport, type MatchReason, type OutreachDraft, type OutreachMode, type Sentence,
  SentenceKind, type SentMessage,
} from "@/lib/contracts";
import { getChosenEmail } from "@/lib/emailfinder/service";
import { proofFactId } from "@/lib/facts";
import { checkGrounding } from "@/lib/grounding/check";
import { HttpError, notFound } from "@/lib/http";
import { lintDraft, MAX_BODY_WORDS, wordCount } from "@/lib/lint";
import { getMatch } from "@/lib/matching/service";
import { isOwner, maskEmail } from "@/lib/session";
import { ensureProofPage, pickProof, proofUrl } from "@/lib/tracking/proof-page";
import { describeProblems, enforceStructure, fixSubjects, generate, type Built } from "./generate";
import { allFacts, buildComposeInput } from "./input";
import { loadKnownEntities } from "./known";
import { renderBody } from "./render";
import { templateEmail, type TemplateContext } from "./template";

type Db = Awaited<ReturnType<typeof getDb>>;

export const SaveInput = z.object({
  subject: z.string().max(300).optional(),
  sentences: z.array(z.object({
    text: z.string().trim().min(1).max(800),
    kind: SentenceKind.optional(),
    /** Left out for an edited sentence, it has no sources. */
    factIds: z.array(z.string()).max(20).optional(),
  })).max(24).optional(),
});
export type SaveInput = z.input<typeof SaveInput>;

const EDITABLE_STATUSES = ["draft", "scheduled"] as const;
const EDITABLE = new Set<string>(EDITABLE_STATUSES);

/** Writes to a draft only while it is still one, so a save cannot change the record of an email that is being sent. */
async function updateDraft(db: Db, candidate: Candidate, id: string, set: Partial<typeof schema.outreach.$inferInsert>) {
  const rows = await db.update(schema.outreach).set(set)
    .where(and(eq(schema.outreach.id, id), eq(schema.outreach.candidateId, candidate.id), inArray(schema.outreach.status, [...EDITABLE_STATUSES])))
    .returning({ id: schema.outreach.id });
  if (rows.length === 0) throw new HttpError(409, "This email was already sent, so it cannot be changed.", "not_editable");
}
const uuid = (id: string) => { if (!z.uuid().safeParse(id).success) throw notFound(); return id; };

/** Normalised Levenshtein distance between two texts: 0 is identical, 1 is nothing in common. */
export function editRatio(original: string, current: string): number {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const [a, b] = [norm(original), norm(current)];
  if (a === b) return 0;
  if (a === "" || b === "") return 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length]! / Math.max(a.length, b.length);
}

/** True only with no lint error, no grounding entry and no unsourced body sentence. */
export function canSend(draft: Pick<OutreachDraft, "lint" | "grounding" | "sentences">): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  for (const e of draft.lint.errors) problems.push(e.message);
  for (const g of draft.grounding) {
    const s = draft.sentences[g.sentenceIndex];
    const what = [g.unsourced && "no source", g.unknownEntities.length > 0 && `unsupported: ${g.unknownEntities.join(", ")}`, g.unknownNumbers.length > 0 && `unsupported number: ${g.unknownNumbers.join(", ")}`].filter(Boolean).join("; ");
    problems.push(`Sentence ${g.sentenceIndex + 1}${s ? ` ("${s.text.slice(0, 40)}")` : ""} is flagged: ${what}.`);
  }
  draft.sentences.forEach((s, i) => {
    if (s.kind === "body" && s.factIds.length === 0 && !draft.grounding.some((g) => g.sentenceIndex === i)) problems.push(`Sentence ${i + 1} has no source.`);
  });
  if (draft.sentences.length === 0) problems.push("The email is empty.");
  return { ok: problems.length === 0, problems };
}

type Loaded = {
  row: Outreach; founder: Founder; startup: Startup; input: ComposeInput; ctx: TemplateContext; facts: FactRef[]; known: string[];
};

async function loadParts(db: Db, candidate: Candidate, founderId: string, mode: OutreachMode, reasons: MatchReason[]) {
  const [fs] = await db.select({ founder: schema.founder, startup: schema.startup }).from(schema.founder)
    .innerJoin(schema.startup, eq(schema.startup.id, schema.founder.startupId)).where(eq(schema.founder.id, founderId));
  if (!fs) throw notFound();
  const [facts, proofItems, notes, known] = await Promise.all([
    db.select().from(schema.candidateFact).where(eq(schema.candidateFact.candidateId, candidate.id)),
    db.select().from(schema.proofItem).where(eq(schema.proofItem.candidateId, candidate.id)),
    db.select().from(schema.founderNote).where(and(eq(schema.founderNote.candidateId, candidate.id), eq(schema.founderNote.founderId, founderId))).orderBy(schema.founderNote.createdAt),
    loadKnownEntities(candidate.id),
  ]);
  const input = buildComposeInput({ mode, facts, proofItems, founder: fs.founder, startup: fs.startup, reasons, voiceSample: candidate.voiceSample, notes });
  const proofDetails = Object.fromEntries(pickProof(proofItems, fs.startup).map((p) => [proofFactId(p.id), p]));
  const ctx: TemplateContext = {
    founderFirstName: fs.founder.firstName, founderName: fs.founder.fullName, startupName: fs.startup.name, candidateName: candidate.fullName, proofDetails,
  };
  return { ...fs, input, ctx, facts: allFacts(input), known };
}

async function getReasons(candidate: Candidate, founderId: string): Promise<MatchReason[]> {
  try {
    return (await getMatch(candidate, founderId)).reasons;
  } catch {
    return [];
  }
}

const groundingOf = (sentences: Sentence[], p: Pick<Loaded, "facts" | "known" | "ctx">): GroundingReport =>
  checkGrounding({
    sentences, facts: p.facts, knownEntities: p.known,
    context: { founderName: p.ctx.founderName, startupName: p.ctx.startupName, candidateName: p.ctx.candidateName },
  });

/** The lint rules, plus a source check on the subject: it is a claim too, and the user can type anything there. */
function lintOf(subject: string, sentences: Sentence[], body: string, p: Pick<Loaded, "founder" | "startup" | "facts" | "known" | "ctx">): LintReport {
  const lint = lintDraft({ subject, sentences, body, founderFirstName: p.founder.firstName, startupName: p.startup.name });
  const valid = new Set(p.facts.map((f) => f.id));
  const own = p.ctx.candidateName?.trim();
  const [flag] = groundingOf([{
    text: own ? subject.replaceAll(own, "") : subject, kind: "ask", factIds: [...new Set(sentences.flatMap((s) => s.factIds))].filter((id) => valid.has(id)),
  }], p);
  const unsupported = flag ? [...flag.unknownEntities, ...flag.unknownNumbers] : [];
  if (unsupported.length === 0) return lint;
  return { ...lint, errors: [...lint.errors, { rule: "subject_source", message: `The subject mentions ${unsupported.join(", ")}, which no fact in this email supports.` }] };
}

type Email = { subjectOptions: string[]; sentences: Sentence[]; provider: string };

/** Ask the model, enforce the structure, check grounding, and try once more with the flags listed. Flags that remain are kept, not hidden. */
async function buildEmail(candidate: Candidate, p: Pick<Loaded, "input" | "ctx" | "facts" | "known">): Promise<Email> {
  const attempt = async (problems: string[]) => {
    const g = await generate(p.input, p.ctx, candidate.id, problems);
    const built = enforceStructure(g.email, p.input, p.ctx);
    const report = groundingOf(built.sentences, p);
    return { g, built, report, problems: describeProblems(built, report) };
  };
  let a = await attempt([]);
  if (a.problems.length > 0 && a.g.provider !== "template") a = await attempt(a.problems);
  let { built } = a;
  let provider = a.g.provider;
  // Still too long after a retry: use the template, which is short by construction. Nothing is trimmed silently.
  if (wordCount(built.sentences.map((s) => s.text).join(" ")) > MAX_BODY_WORDS) {
    const t = templateEmail(p.input, p.ctx);
    built = enforceStructure(t, p.input, p.ctx);
    provider = "template";
  }
  const subjectOptions = fixSubjects(built.subjectOptions, built, p.input, p.ctx, p.known);
  return { subjectOptions, sentences: (built as Built).sentences, provider };
}

const maskIn = (text: string) => text.replace(/[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/g, (m) => maskEmail(m));

function maskMessage(m: SentMessage | null): SentMessage | null {
  if (!m) return null;
  return { from: maskEmail(m.from), to: maskEmail(m.to), intendedTo: maskEmail(m.intendedTo), subject: maskIn(m.subject), text: maskIn(m.text) };
}

async function toDraft(db: Db, candidate: Candidate, row: Outreach, p: Loaded, slug: string | null): Promise<OutreachDraft> {
  const sentences = row.sentences;
  const body = renderBody(sentences, { candidateName: candidate.fullName, proofUrl: slug ? proofUrl(slug) : null });
  const owner = await isOwner();
  const chosen = await getChosenEmail(row.founderId);
  const address = row.toAddress ?? null;
  return {
    id: row.id, founderId: row.founderId, founderName: p.founder.fullName, startupName: p.startup.name, mode: row.mode, status: row.status,
    subject: row.subject, subjectOptions: row.subjectOptions, sentences, body, facts: p.facts,
    grounding: groundingOf(sentences, p),
    lint: lintOf(row.subject, sentences, body, p),
    proofSlug: slug,
    scheduledFor: row.status === "scheduled" ? (row.scheduledFor?.toISOString() ?? null) : null,
    toAddress: address === null ? null : owner ? address : maskEmail(address),
    emailClass: chosen && (address === null || chosen.address === address) ? chosen.class : null,
    catchAll: chosen && (address === null || chosen.address === address) ? chosen.catchAll : null,
    provider: row.provider,
    sentVia: row.sentVia,
    sentMessage: owner ? row.sentMessage : maskMessage(row.sentMessage),
  };
}

async function loadRow(db: Db, candidate: Candidate, outreachId: string): Promise<Loaded> {
  const [row] = await db.select().from(schema.outreach)
    .where(and(eq(schema.outreach.id, uuid(outreachId)), eq(schema.outreach.candidateId, candidate.id)));
  if (!row) throw notFound();
  const parts = await loadParts(db, candidate, row.founderId, row.mode, []);
  return { row, ...parts };
}

async function slugOf(candidate: Candidate, outreachId: string): Promise<string> {
  return (await ensureProofPage(candidate.id, outreachId)).slug;
}

/** The stored fields that depend on the sentences, recomputed on the server. */
function derived(candidate: Candidate, p: Pick<Loaded, "founder" | "startup" | "facts" | "known" | "ctx">, subject: string, sentences: Sentence[], slug: string | null) {
  const body = renderBody(sentences, { candidateName: candidate.fullName, proofUrl: slug ? proofUrl(slug) : null });
  return { body, lintReport: lintOf(subject, sentences, body, p) };
}

/** The founder's draft for this candidate. A second call returns the same draft, even when two requests race. */
export async function composeDraft(candidate: Candidate, founderId: string, mode: OutreachMode): Promise<OutreachDraft> {
  const db = await getDb();
  const [existing] = await db.select({ id: schema.outreach.id }).from(schema.outreach)
    .where(and(eq(schema.outreach.candidateId, candidate.id), eq(schema.outreach.founderId, uuid(founderId))));
  if (existing) return loadDraft(candidate, existing.id);

  const p = await loadParts(db, candidate, founderId, mode, await getReasons(candidate, founderId));
  const email = await buildEmail(candidate, p);
  const chosen = await getChosenEmail(founderId);
  const subject = email.subjectOptions[0] ?? "";
  const { body, lintReport } = derived(candidate, p, subject, email.sentences, null);
  await db.insert(schema.outreach).values({
    candidateId: candidate.id, founderId, mode, subject, subjectOptions: email.subjectOptions, sentences: email.sentences, body, aiBodyOriginal: body,
    lintReport, provider: email.provider, toAddress: chosen?.address ?? null,
  }).onConflictDoNothing({ target: [schema.outreach.candidateId, schema.outreach.founderId] });
  const [row] = await db.select().from(schema.outreach)
    .where(and(eq(schema.outreach.candidateId, candidate.id), eq(schema.outreach.founderId, founderId)));
  if (!row) throw new HttpError(500, "Could not save the draft.", "internal");
  const slug = await slugOf(candidate, row.id);
  // The stored body and original were made before the link existed. Make them match what is shown.
  if (row.aiBodyOriginal === body && row.body === body) {
    const fresh = derived(candidate, p, row.subject, row.sentences, slug);
    await db.update(schema.outreach).set({ body: fresh.body, aiBodyOriginal: fresh.body, lintReport: fresh.lintReport }).where(eq(schema.outreach.id, row.id));
  }
  return loadDraft(candidate, row.id);
}

export async function loadDraft(candidate: Candidate, outreachId: string): Promise<OutreachDraft> {
  const db = await getDb();
  let p = await loadRow(db, candidate, outreachId);
  const chosen = await getChosenEmail(p.row.founderId);
  // Until it is sent, the intended address follows the best address found.
  if (chosen && EDITABLE.has(p.row.status) && p.row.toAddress !== chosen.address) {
    await db.update(schema.outreach).set({ toAddress: chosen.address })
      .where(and(eq(schema.outreach.id, p.row.id), inArray(schema.outreach.status, [...EDITABLE_STATUSES])));
    p = { ...p, row: { ...p.row, toAddress: chosen.address } };
  }
  const slug = (await db.select({ slug: schema.proofPage.slug }).from(schema.proofPage).where(eq(schema.proofPage.outreachId, p.row.id)))[0]?.slug ?? null;
  return toDraft(db, candidate, p.row, p, slug);
}

const sameText = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

export async function saveDraft(candidate: Candidate, outreachId: string, raw: SaveInput): Promise<OutreachDraft> {
  const input = SaveInput.parse(raw);
  const db = await getDb();
  const p = await loadRow(db, candidate, outreachId);
  if (!EDITABLE.has(p.row.status)) throw new HttpError(409, "This email was already sent, so it cannot be changed.", "not_editable");

  let sentences = p.row.sentences;
  if (input.sentences) {
    const stored = p.row.sentences;
    const valid = new Set(p.facts.map((f) => f.id));
    sentences = input.sentences.map((s, i): Sentence => {
      const same = stored[i] && sameText(stored[i]!.text, s.text) ? stored[i]! : stored.find((o) => sameText(o.text, s.text));
      const slot = same ?? (input.sentences!.length === stored.length ? stored[i] : undefined);
      const factIds = s.factIds ?? (same ? same.factIds : []);
      const unknown = factIds.filter((id) => !valid.has(id));
      if (unknown.length > 0) throw new HttpError(400, "A source fact does not exist for this email.", "unknown_fact");
      // The user may mark a sentence as an opinion, or back to body. Greeting, ask and sign-off stay where the server put them.
      let kind: Sentence["kind"] = slot?.kind ?? "body";
      if (s.kind === "opinion") kind = "opinion";
      else if (s.kind === "body" && kind === "opinion") kind = "body";
      else if (!slot && (s.kind === "body" || s.kind === undefined)) kind = "body";
      return { text: s.text.replace(/\s+/g, " ").trim(), kind, factIds: [...new Set(factIds)] };
    });
  }
  const subject = input.subject === undefined ? p.row.subject : input.subject.replace(/[\r\n]+/g, " ").trim();
  const slug = await slugOf(candidate, p.row.id);
  const d = derived(candidate, p, subject, sentences, slug);
  await updateDraft(db, candidate, p.row.id, {
    subject, sentences, body: d.body, lintReport: d.lintReport, editRatio: editRatio(p.row.aiBodyOriginal ?? d.body, d.body),
  });
  return loadDraft(candidate, p.row.id);
}

/** A whole new email, or one new sentence at `sentenceIndex`. */
export async function regenerate(candidate: Candidate, outreachId: string, sentenceIndex?: number): Promise<OutreachDraft> {
  const db = await getDb();
  const base = await loadRow(db, candidate, outreachId);
  if (!EDITABLE.has(base.row.status)) throw new HttpError(409, "This email was already sent, so it cannot be changed.", "not_editable");
  if (sentenceIndex !== undefined && (!Number.isInteger(sentenceIndex) || sentenceIndex < 0 || sentenceIndex >= base.row.sentences.length)) {
    throw new HttpError(400, "There is no such sentence.", "bad_index");
  }
  const p = await loadParts(db, candidate, base.row.founderId, base.row.mode, await getReasons(candidate, base.row.founderId));
  const email = await buildEmail(candidate, p);
  const slug = await slugOf(candidate, base.row.id);

  if (sentenceIndex === undefined) {
    const subject = email.subjectOptions[0] ?? "";
    const d = derived(candidate, p, subject, email.sentences, slug);
    await updateDraft(db, candidate, base.row.id, {
      subject, subjectOptions: email.subjectOptions, sentences: email.sentences, body: d.body, aiBodyOriginal: d.body, editRatio: null, lintReport: d.lintReport, provider: email.provider,
    });
    return loadDraft(candidate, base.row.id);
  }

  const current = base.row.sentences;
  const target = current[sentenceIndex]!;
  if (target.kind === "opinion") throw new HttpError(400, "An opinion is your own. Edit or delete it instead.", "opinion_not_regenerable");
  // The new sentence is the one in the same role: the greeting, the ask, the sign-off, or the next unused body sentence.
  const pool = email.sentences.filter((s) => s.kind === target.kind);
  const used = new Set(current.map((s) => s.text));
  const nth = current.slice(0, sentenceIndex).filter((s) => s.kind === target.kind).length;
  const replacement = target.kind === "body" ? (pool.find((s) => !used.has(s.text)) ?? pool[nth]) : pool[0];
  if (!replacement) throw new HttpError(409, "No other wording was found for this sentence.", "no_alternative");
  const next = current.map((s, i) => (i === sentenceIndex ? replacement : s));
  const d = derived(candidate, p, base.row.subject, next, slug);
  await updateDraft(db, candidate, base.row.id, {
    sentences: next, body: d.body, lintReport: d.lintReport, editRatio: editRatio(base.row.aiBodyOriginal ?? d.body, d.body),
  });
  return loadDraft(candidate, base.row.id);
}
