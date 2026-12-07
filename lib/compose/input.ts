import type { CandidateFact, Founder, FounderNote, ProofItem, Startup } from "@/db/schema";
import type { ComposeInput, MatchReason, OutreachMode } from "@/lib/contracts";
import { candidateFactRefs, founderFactRefs, noteFactRefs, proofFactRefs, startupFactRefs } from "@/lib/facts";
import { pickProof } from "@/lib/tracking/proof-page";

const MAX_VOICE_CHARS = 1500;

export type ComposeRows = {
  mode: OutreachMode;
  facts: CandidateFact[];
  proofItems: ProofItem[];
  founder: Founder;
  startup: Startup;
  reasons: MatchReason[];
  voiceSample?: string | null;
  /** Things the founder wrote, pasted by the candidate. */
  notes?: FounderNote[];
};

/**
 * The only way a prompt or template gets its facts. Unconfirmed candidate facts are dropped, proof is limited to
 * what `pickProof` returns, and a match reason survives only when every fact it cites is in the lists, so no reason
 * can carry the text of a fact that was left out.
 */
export function buildComposeInput(rows: ComposeRows): ComposeInput {
  const candidateFacts = candidateFactRefs(rows.facts);
  const proof = proofFactRefs(pickProof(rows.proofItems, rows.startup));
  const founderFacts = [...founderFactRefs(rows.founder, rows.startup), ...startupFactRefs(rows.startup), ...noteFactRefs(rows.notes ?? [], rows.founder)];
  const ids = new Set([...candidateFacts, ...proof, ...founderFacts].map((f) => f.id));
  const reasons = rows.reasons
    .filter((r) => r.factIds.length > 0 && r.factIds.every((id) => ids.has(id)))
    .sort((a, b) => b.weight * b.value - a.weight * a.value);
  return { mode: rows.mode, candidateFacts, founderFacts, proof, reasons, voiceSample: rows.voiceSample?.trim().slice(0, MAX_VOICE_CHARS) || undefined };
}

/** Everything a draft may cite. */
export const allFacts = (i: ComposeInput) => [...i.candidateFacts, ...i.founderFacts, ...i.proof];

/** Names the template and the checker need, none of which are facts. */
export type ComposeContext = { founderFirstName: string; founderName: string; startupName: string; candidateName: string };
