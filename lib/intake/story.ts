import { z } from "zod";
import { checkGrounding } from "@/lib/grounding/check";
import type { Candidate, CandidateFact, ProofItem } from "@/db/schema";
import type { FactRef, Sentence } from "@/lib/contracts";
import { candidateFactRefs, proofFactRefs, candidateFactId, proofFactId } from "@/lib/facts";
import { HttpError } from "@/lib/http";
import { complete } from "@/lib/llm";

export const STORY_MAX = 300;

/** Confirmed facts and verified proof only. */
export function storySources(facts: CandidateFact[], proof: ProofItem[]) {
  const confirmed = facts.filter((f) => f.userConfirmed);
  const verified = proof.filter((p) => p.verified);
  const refs: FactRef[] = [...candidateFactRefs(confirmed), ...proofFactRefs(verified)];
  const known = [
    ...confirmed.flatMap((f) => [f.value, f.normalizedValue ?? ""]),
    ...verified.flatMap((p) => [p.title, ...(p.targetRepo ? [p.targetRepo, ...p.targetRepo.split("/")] : []), ...p.skills]),
  ].filter(Boolean);
  return { confirmed, verified, refs, known };
}

const join = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

export function fallbackStory(confirmed: CandidateFact[], verified: ProofItem[]): { text: string; factIds: string[] } {
  const pick = (kind: CandidateFact["kind"], n: number) => confirmed.filter((f) => f.kind === kind).slice(0, n);
  const edu = pick("education", 1), co = pick("company", 2), sk = pick("skill", 3);
  // Only your own repositories and launches were "built". A merged change or an award was not.
  const proof = verified.filter((p) => p.kind === "repo" || p.kind === "launch").slice(0, 1);
  const name = (f: CandidateFact) => f.normalizedValue ?? f.value;
  const parts: string[] = [];
  if (edu.length) parts.push(`studied at ${name(edu[0]!)}`);
  if (co.length) parts.push(`worked at ${join(co.map(name))}`);
  if (sk.length) parts.push(`work with ${join(sk.map(name))}`);
  if (proof.length) parts.push(`built ${proof[0]!.title}`);
  const text = parts.length ? `I ${join(parts)}.` : "";
  const factIds = [...edu, ...co, ...sk].map((f) => candidateFactId(f.id)).concat(proof.map((p) => proofFactId(p.id)));
  return { text, factIds };
}

/** Words in the text that the facts do not support, or an empty list. */
export function unsupportedIn(text: string, sources: ReturnType<typeof storySources>, candidate: Pick<Candidate, "fullName">): string[] {
  const sentence: Sentence = { text, kind: "body", factIds: sources.refs.map((r) => r.id) };
  const report = checkGrounding({ sentences: [sentence], facts: sources.refs, knownEntities: sources.known, context: { candidateName: candidate.fullName } });
  return report.flatMap((r) => [...r.unknownEntities, ...r.unknownNumbers]);
}

export function assertStory(text: string, sources: ReturnType<typeof storySources>, candidate: Pick<Candidate, "fullName">) {
  if (text.length > STORY_MAX) throw new HttpError(400, `Keep it under ${STORY_MAX} characters.`, "story_too_long");
  if (sources.refs.length === 0) throw new HttpError(400, "Confirm some facts first. A story line can only use confirmed facts and working proof.", "story_no_facts");
  const bad = unsupportedIn(text, sources, candidate);
  if (bad.length > 0) throw new HttpError(422, `Not saved. These are not in your confirmed facts or proof: ${bad.join(", ")}.`, "story_unsupported");
}

export async function draftStory(candidate: Candidate, facts: CandidateFact[], proof: ProofItem[]) {
  const sources = storySources(facts, proof);
  if (sources.refs.length === 0) throw new HttpError(400, "Confirm some facts first. A story line can only use confirmed facts and working proof.", "story_no_facts");
  const fallback = fallbackStory(sources.confirmed, sources.verified);
  const res = await complete({
    feature: "story_line",
    system: `Write one first-person sentence of at most 40 words that sums up a job seeker. Use only the facts listed. Do not add names, numbers, claims or adjectives that are not in the facts. No buzzwords. Reply with text and the ids of the facts you used.`,
    user: `Facts:\n${sources.refs.map((r) => `- ${r.id}: ${r.text}`).join("\n")}`,
    schema: z.object({ text: z.string().trim().min(1).max(STORY_MAX), factIds: z.array(z.string()) }),
    fallback: () => fallback,
    candidateId: candidate.id,
  });
  const ids = new Set(sources.refs.map((r) => r.id));
  let { text, factIds } = res.data;
  let usedFallback = res.usage.provider === "template";
  if (unsupportedIn(text, sources, candidate).length > 0) { ({ text, factIds } = fallback); usedFallback = true; }
  return { text, factIds: factIds.filter((i) => ids.has(i)), usedFallback };
}
