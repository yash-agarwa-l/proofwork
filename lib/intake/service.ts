import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { Candidate, CandidateFact } from "@/db/schema";
import type { FactKind, Goals } from "@/lib/contracts";
import { key, normalize } from "@/lib/facts";
import { notFound } from "@/lib/http";
import { checkUrl } from "./check-url";
import { extractProfile } from "./extract";
import { parseCv } from "./parse";
import type { BasicsDto } from "./schemas";

const { candidateFact: facts, candidate: candidates, proofItem: proofs } = schema;
const KIND_ORDER: FactKind[] = ["education", "company", "skill", "community", "interest", "achievement"];

export async function listFacts(candidateId: string): Promise<CandidateFact[]> {
  const db = await getDb();
  const rows = await db.select().from(facts).where(eq(facts.candidateId, candidateId)).orderBy(asc(facts.createdAt), asc(facts.value));
  return rows.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
}

export const basicsOf = (c: Pick<Candidate, "fullName" | "email" | "headline">): BasicsDto => ({ fullName: c.fullName, email: c.email ?? "", headline: c.headline ?? "" });

/** Reads, parses and extracts first. Only when all of that worked is anything written. */
export async function importCv(candidate: Candidate, file: Uint8Array) {
  const { text } = await parseCv(file);
  const extracted = await extractProfile(text, candidate.id);
  const db = await getDb();
  let added = 0;
  const updated = await db.transaction(async (tx) => {
    // Unconfirmed facts from an earlier CV are replaced. Confirmed ones stay.
    await tx.delete(facts).where(and(eq(facts.candidateId, candidate.id), eq(facts.source, "cv"), eq(facts.userConfirmed, false)));
    const kept = await tx.select().from(facts).where(eq(facts.candidateId, candidate.id));
    const have = new Set(kept.map((f) => `${f.kind}:${key(f.normalizedValue ?? f.value)}`));
    const rows = [];
    for (const f of extracted.facts) {
      const value = f.value.trim();
      if (!value) continue;
      const normalizedValue = normalize(f.kind, value);
      const id = `${f.kind}:${key(normalizedValue)}`;
      if (have.has(id)) continue;
      have.add(id);
      rows.push({ candidateId: candidate.id, kind: f.kind, value, normalizedValue, source: "cv" as const, sourceSpan: f.sourceSpan, confidence: f.confidence, userConfirmed: false });
    }
    if (rows.length > 0) await tx.insert(facts).values(rows);
    added = rows.length;
    const [row] = await tx.update(candidates).set({
      rawCvText: text,
      fullName: candidate.fullName.trim() ? candidate.fullName : extracted.fullName,
      email: candidate.email || extracted.email || null,
      headline: candidate.headline || extracted.headline || null,
    }).where(eq(candidates.id, candidate.id)).returning();
    return row!;
  });
  return { candidate: updated, usedFallback: extracted.usedFallback, added, dropped: extracted.dropped };
}

async function ownFact(candidateId: string, id: string): Promise<CandidateFact> {
  const db = await getDb();
  const [row] = await db.select().from(facts).where(and(eq(facts.id, id), eq(facts.candidateId, candidateId))).limit(1);
  if (!row) throw notFound("Fact not found");
  return row;
}

/** A fact the visitor adds is theirs, so it counts as confirmed. Adding the same fact again returns the existing one. */
export async function createFact(candidateId: string, input: { kind: FactKind; value: string }) {
  const value = input.value.trim();
  const normalizedValue = normalize(input.kind, value);
  const db = await getDb();
  const same = (await db.select().from(facts).where(and(eq(facts.candidateId, candidateId), eq(facts.kind, input.kind))))
    .find((f) => key(f.normalizedValue ?? f.value) === key(normalizedValue));
  if (same) {
    if (same.userConfirmed) return same;
    const [row] = await db.update(facts).set({ userConfirmed: true }).where(eq(facts.id, same.id)).returning();
    return row!;
  }
  const [row] = await db.insert(facts).values({ candidateId, kind: input.kind, value, normalizedValue, source: "form", userConfirmed: true, confidence: 1 }).returning();
  return row!;
}

export async function updateFact(candidateId: string, id: string, patch: { value?: string; kind?: FactKind; confirmed?: boolean }) {
  const current = await ownFact(candidateId, id);
  const kind = patch.kind ?? current.kind;
  const value = patch.value?.trim() ?? current.value;
  const set: Partial<typeof facts.$inferInsert> = { kind, value, normalizedValue: normalize(kind, value) };
  if (patch.confirmed !== undefined) set.userConfirmed = patch.confirmed;
  const db = await getDb();
  const [row] = await db.update(facts).set(set).where(and(eq(facts.id, id), eq(facts.candidateId, candidateId))).returning();
  return row!;
}

export async function deleteFact(candidateId: string, id: string) {
  await ownFact(candidateId, id);
  const db = await getDb();
  await db.delete(facts).where(and(eq(facts.id, id), eq(facts.candidateId, candidateId)));
}

export async function confirmFacts(candidateId: string, which: { all: true } | { ids: string[] }) {
  const db = await getDb();
  const scope = "all" in which ? eq(facts.candidateId, candidateId) : and(eq(facts.candidateId, candidateId), inArray(facts.id, which.ids));
  await db.update(facts).set({ userConfirmed: true }).where(scope);
  return listFacts(candidateId);
}

export async function saveBasics(candidateId: string, b: { fullName: string; email: string; headline: string }) {
  const db = await getDb();
  const [row] = await db.update(candidates).set({ fullName: b.fullName, email: b.email || null, headline: b.headline || null }).where(eq(candidates.id, candidateId)).returning();
  return row!;
}

export async function saveGoals(candidateId: string, goals: Goals) {
  const db = await getDb();
  const [row] = await db.update(candidates).set({ goals }).where(eq(candidates.id, candidateId)).returning();
  return row!;
}

// Proof items
export async function listProof(candidateId: string) {
  const db = await getDb();
  return db.select().from(proofs).where(eq(proofs.candidateId, candidateId)).orderBy(asc(proofs.createdAt));
}

async function ownProof(candidateId: string, id: string) {
  const db = await getDb();
  const [row] = await db.select().from(proofs).where(and(eq(proofs.id, id), eq(proofs.candidateId, candidateId))).limit(1);
  if (!row) throw notFound("Proof item not found");
  return row;
}

type ProofFields = { kind: typeof proofs.$inferInsert.kind; title: string; url: string; summary: string; skills: string[]; metric?: string; targetRepo?: string };

export async function createProof(candidateId: string, input: ProofFields) {
  const check = await checkUrl(input.url);
  const db = await getDb();
  const [row] = await db.insert(proofs).values({
    candidateId, kind: input.kind, title: input.title, url: input.url, summary: input.summary, skills: input.skills,
    metric: input.metric || null, targetRepo: input.targetRepo || null, verified: check.reachable,
  }).returning();
  return { item: row!, warning: check.reachable ? null : (check.reason ?? "The link could not be reached.") };
}

export async function updateProof(candidateId: string, id: string, patch: Partial<ProofFields> & { recheck?: boolean }) {
  const current = await ownProof(candidateId, id);
  const { recheck, ...fields } = patch;
  const set: Partial<typeof proofs.$inferInsert> = {};
  if (fields.kind) set.kind = fields.kind;
  if (fields.title !== undefined) set.title = fields.title;
  if (fields.summary !== undefined) set.summary = fields.summary;
  if (fields.skills !== undefined) set.skills = fields.skills;
  if (fields.metric !== undefined) set.metric = fields.metric || null;
  if (fields.targetRepo !== undefined) set.targetRepo = fields.targetRepo || null;
  let warning: string | null = null;
  if ((fields.url !== undefined && fields.url !== current.url) || recheck) {
    const url = fields.url ?? current.url;
    const check = await checkUrl(url);
    set.url = url;
    set.verified = check.reachable;
    if (!check.reachable) warning = check.reason ?? "The link could not be reached.";
  }
  const db = await getDb();
  const [row] = Object.keys(set).length > 0
    ? await db.update(proofs).set(set).where(and(eq(proofs.id, id), eq(proofs.candidateId, candidateId))).returning()
    : [current];
  return { item: row!, warning };
}

export async function deleteProof(candidateId: string, id: string) {
  await ownProof(candidateId, id);
  const db = await getDb();
  await db.delete(proofs).where(and(eq(proofs.id, id), eq(proofs.candidateId, candidateId)));
}
