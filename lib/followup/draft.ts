import type { Startup, ProofItem } from "@/db/schema";
import type { FactRef, Sentence } from "@/lib/contracts";
import { proofFactId, startupFactId } from "@/lib/facts";
import { MAX_FOLLOW_UP_WORDS } from "./rules";
import type { NewThing } from "./rules";
import { wordCount } from "@/lib/lint";

const stripDot = (s: string) => s.trim().replace(/[.\s]+$/, "");
const WEAK = /just (following|checking)|following up|follow-up|bump|circling back|touching base|checking in|any update/i;

export interface FollowUpContext {
  founderFirstName: string;
  startupName: string;
}

/**
 * Greeting, the new thing first, one ask, sign-off. Deterministic.
 * A manual new thing is the candidate's own words and is kept as an opinion, so it needs no source.
 */
export function buildFollowUpSentences(args: {
  thing: NewThing; ctx: FollowUpContext; proof?: Pick<ProofItem, "id" | "title" | "metric"> | null; startup: Pick<Startup, "id" | "recentSignal">; manualText?: string;
}): Sentence[] {
  const { thing, ctx } = args;
  const out: Sentence[] = [{ text: `Hi ${ctx.founderFirstName},`, kind: "greeting", factIds: [] }];
  if (thing.kind === "proof" && args.proof) {
    const metric = args.proof.metric ? `, with ${stripDot(args.proof.metric)}` : "";
    out.push({ text: `I have one more piece of work to share: ${stripDot(args.proof.title)}${metric}.`, kind: "body", factIds: [proofFactId(args.proof.id)] });
  } else if (thing.kind === "signal" && args.startup.recentSignal) {
    out.push({ text: `I saw the news: ${stripDot(args.startup.recentSignal)}.`, kind: "body", factIds: [startupFactId(args.startup.id, "recent_signal")] });
  } else if (thing.kind === "manual" && args.manualText) {
    out.push({ text: args.manualText.trim(), kind: "opinion", factIds: [] });
  }
  out.push({ text: `Would you have a short call free this week to talk about ${ctx.startupName}?`, kind: "ask", factIds: [] });
  out.push({ text: "Thanks,", kind: "signoff", factIds: [] });
  return out;
}

/** Problems specific to follow-ups, on top of the usual lint. */
export function followUpProblems(sentences: Sentence[]): string[] {
  const out: string[] = [];
  const words = wordCount(sentences.map((s) => s.text).join(" "));
  if (words > MAX_FOLLOW_UP_WORDS) out.push(`A follow-up has ${words} words. Keep it to ${MAX_FOLLOW_UP_WORDS} or fewer.`);
  const weak = sentences.find((s) => WEAK.test(s.text));
  if (weak) out.push(`Do not open with a nudge ("${weak.text.slice(0, 40)}"). Say what is new.`);
  const firstBody = sentences.find((s) => s.kind === "body" || s.kind === "opinion");
  if (!firstBody) out.push("Say what is new.");
  const iBody = sentences.findIndex((s) => s.kind === "body" || s.kind === "opinion");
  const iAsk = sentences.findIndex((s) => s.kind === "ask");
  if (iBody !== -1 && iAsk !== -1 && iAsk < iBody) out.push("Put the new thing before the ask.");
  return out;
}

export const startupContextFact = (facts: FactRef[]) => facts.find((f) => f.owner === "startup");
