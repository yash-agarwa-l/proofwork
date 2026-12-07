import type { EmailClass, SmtpResult } from "@/lib/contracts";
import { LEARNED_PRIOR } from "./patterns";

export interface ScoreInput {
  /** true, false, or null when the lookup failed and nothing is known. */
  hasMx: boolean | null;
  smtp: SmtpResult;
  /** true, false, or null when inconclusive. Only meaningful if `domainTested`. */
  catchAll: boolean | null;
  /** Whether the catch-all test was attempted from this machine. */
  domainTested: boolean;
  /** The candidate follows the pattern learned for the domain. */
  matchesLearned: boolean;
  /** Prior of the candidate's pattern (see PRIOR). */
  prior: number;
  disposable?: boolean;
}

export const CAP_UNCERTAIN_DOMAIN = 55;

export function classOf(confidence: number): EmailClass {
  if (confidence >= 80) return "verified";
  if (confidence >= 50) return "risky";
  if (confidence >= 1) return "guess";
  return "invalid";
}

/**
 * Confidence from 0 to 100.
 * - No MX, a rejected recipient or a disposable domain: 0.
 * - Accepted on a domain that is confirmed not catch-all: 90, plus 5 for the learned pattern.
 * - Catch-all or inconclusive domain: the prior only, capped at 55.
 * - Unknown or not tested: 60 for the learned pattern, otherwise the prior.
 */
export function scoreCandidate(i: ScoreInput): { confidence: number; class: EmailClass } {
  const base = i.matchesLearned ? Math.max(i.prior, LEARNED_PRIOR) : i.prior;
  let confidence: number;
  if (i.hasMx === false || i.disposable || i.smtp === "rejected") confidence = 0;
  else if (i.smtp === "accepted" && i.domainTested && i.catchAll === false) confidence = 90 + (i.matchesLearned ? 5 : 0);
  else if (i.domainTested && i.catchAll !== false) confidence = Math.min(base, CAP_UNCERTAIN_DOMAIN);
  else confidence = base;
  const cls = classOf(confidence);
  // Belt and braces: only an accepted address on a confirmed non-catch-all domain may be verified.
  const mayVerify = i.smtp === "accepted" && i.domainTested && i.catchAll === false;
  return { confidence: cls === "verified" && !mayVerify ? 49 : confidence, class: cls === "verified" && !mayVerify ? "guess" : cls };
}

export interface EvidenceInput extends ScoreInput {
  learnedPattern?: string | null;
  patternEvidence?: string | null;
  pattern: string;
  /** Owner only. A name, a domain and a pattern together give the full address, so public text leaves the pattern out. */
  revealPattern?: boolean;
}

/** One line for the report. Never contains an address, or a pattern unless `revealPattern` is set. */
export function describeEvidence(i: EvidenceInput): string {
  const parts: string[] = [];
  if (i.hasMx === false) return "no MX record";
  if (i.disposable) return "disposable domain";
  if (i.smtp === "accepted") parts.push(i.catchAll === false ? "accepted by server, domain is not catch-all" : "accepted, but domain accepts anything");
  else if (i.smtp === "rejected") parts.push("rejected by server");
  else if (i.smtp === "unknown") parts.push("server gave no clear answer");
  else parts.push(i.domainTested ? "not probed" : "port 25 not tested");
  if (i.domainTested && i.catchAll === true) parts.push("catch-all domain");
  if (i.domainTested && i.catchAll === null) parts.push("catch-all test inconclusive");
  const shown = i.revealPattern ? ` ${i.pattern}` : "";
  // The stored evidence is "<page> (<pattern>)". Only the page is public.
  const page = i.patternEvidence?.replace(/\s*\([^()]*\)$/, "");
  if (i.matchesLearned) parts.push(`follows the company's own address pattern${shown}${page ? `, seen at ${page}` : ""}`);
  else parts.push(`guessed pattern${shown}`);
  return parts.join("; ");
}
