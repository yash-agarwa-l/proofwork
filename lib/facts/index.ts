import type { CandidateFact, Founder, FounderNote, ProofItem, Startup } from "@/db/schema";
import type { FactRef, Sector } from "@/lib/contracts";
import { SECTOR_LABEL, STAGE_LABEL } from "@/lib/labels";

export * from "./normalize";

// The only place fact ids are made. Matching, compose, profile and proof pages all use these.
export const candidateFactId = (id: string) => `candidate:${id}`;
export const proofFactId = (id: string) => `proof:${id}`;
export const founderFactId = (id: string, field: string, i?: number) => `founder:${id}:${field}${i === undefined ? "" : `:${i}`}`;
export const startupFactId = (id: string, field: string, i?: number) => `startup:${id}:${field}${i === undefined ? "" : `:${i}`}`;

/** The page a field came from, or undefined. A fact without one is never shown or cited. */
export function sourceOf(row: { factSources: Record<string, string> }, field: string, i?: number): string | undefined {
  return (i === undefined ? undefined : row.factSources[`${field}.${i}`]) ?? row.factSources[field];
}

const CANDIDATE_TEXT: Record<CandidateFact["kind"], (v: string) => string> = {
  education: (v) => `Studied at ${v}`,
  company: (v) => `Worked at ${v}`,
  skill: (v) => `Works with ${v}`,
  interest: (v) => `Interested in ${v}`,
  community: (v) => `Part of ${v}`,
  achievement: (v) => v,
};

/** Emails may cite confirmed facts only. Pass `includeUnconfirmed` for matching. */
export function candidateFactRefs(facts: CandidateFact[], opts: { includeUnconfirmed?: boolean } = {}): FactRef[] {
  return facts.filter((f) => f.userConfirmed || opts.includeUnconfirmed).map((f) => {
    const name = f.normalizedValue && f.normalizedValue !== f.value ? `${f.value} (${f.normalizedValue})` : f.value;
    return { id: candidateFactId(f.id), owner: "candidate", text: CANDIDATE_TEXT[f.kind](name), sourceUrl: f.sourceUrl ?? undefined };
  });
}

export function proofFactRefs(items: ProofItem[]): FactRef[] {
  return items.map((p) => ({
    id: proofFactId(p.id),
    owner: "proof",
    text: [p.title, p.summary, p.metric, p.targetRepo && `Repository: ${p.targetRepo}`, p.skills.length > 0 && `Uses ${p.skills.join(", ")}`].filter(Boolean).join(". "),
    sourceUrl: p.url,
  }));
}

export function founderFactRefs(f: Founder, s: Startup): FactRef[] {
  const out: FactRef[] = [];
  const add = (field: string, text: string, i?: number) => {
    const sourceUrl = sourceOf(f, field, i);
    if (sourceUrl) out.push({ id: founderFactId(f.id, field, i), owner: "founder", text, sourceUrl });
  };
  out.push({ id: founderFactId(f.id, "name"), owner: "founder", text: `${f.fullName} is a founder of ${s.name}`, sourceUrl: f.sourceUrls[0] });
  if (f.role) add("role", `${f.fullName} is ${f.role} at ${s.name}`);
  f.education.forEach((v, i) => add("education", `${f.fullName} studied at ${v}`, i));
  f.priorCompanies.forEach((v, i) => add("prior_companies", `${f.fullName} worked at ${v}`, i));
  f.communities.forEach((v, i) => add("communities", `${f.fullName} is part of ${v}`, i));
  if (f.bio) add("bio", f.bio);
  return out;
}

export function startupFactRefs(s: Startup): FactRef[] {
  const out: FactRef[] = [];
  const add = (field: string, text: string, i?: number, url?: string | null) => {
    const sourceUrl = sourceOf(s, field, i) ?? url ?? undefined;
    if (sourceUrl) out.push({ id: startupFactId(s.id, field, i), owner: "startup", text, sourceUrl });
  };
  if (s.oneLiner) add("one_liner", `${s.name}: ${s.oneLiner}`);
  if (s.description) add("description", s.description);
  if (s.sector) add("sector", `${s.name} works in ${SECTOR_LABEL[s.sector as Sector] ?? s.sector}`);
  if (s.stage) add("stage", `${s.name} is at ${STAGE_LABEL[s.stage]} stage`);
  if (s.city) add("city", `${s.name} is based in ${s.city}`);
  if (s.foundedYear) add("founded_year", `${s.name} was founded in ${s.foundedYear}`);
  s.techTags.forEach((v, i) => add("tech_tags", `${s.name} uses ${v}`, i));
  s.ossDependencies.forEach((v, i) => add("oss_dependencies", `${s.name} depends on ${v}`, i));
  if (s.recentSignal) add("recent_signal", `${s.recentSignal}${s.recentSignalDate ? ` (${s.recentSignalDate})` : ""}`, undefined, s.recentSignalUrl);
  return out;
}

/** The founder's own public words, as pasted by the candidate. */
export const noteFactId = (id: string) => `note:${id}`;
export function noteFactRefs(notes: FounderNote[], f: Pick<Founder, "fullName">): FactRef[] {
  return notes.map((n) => ({ id: noteFactId(n.id), owner: "founder", text: `${f.fullName} wrote: ${n.text}`, sourceUrl: n.url }));
}
