import type { EmailClass, OutreachDraft } from "@/lib/contracts";

export type SendMode = { demo: boolean; transport: "simulated" | "gmail" };
type Draft = Pick<OutreachDraft, "sentences" | "grounding" | "lint">;

export const NO_ADDRESS_LABEL = "no address found";

export type SentenceState =
  | { type: "plain" }
  | { type: "sourced"; count: number }
  | { type: "opinion" }
  | { type: "flagged"; reason: string };

/** Why a sentence is flagged, in plain words. Empty when it is fine. */
export function sentenceState(draft: Draft, index: number): SentenceState {
  const s = draft.sentences[index];
  if (!s) return { type: "plain" };
  const g = draft.grounding.find((x) => x.sentenceIndex === index);
  if (g) {
    const reasons: string[] = [];
    if (g.unsourced) reasons.push("It has no source. Choose the facts it comes from, or mark it as your opinion.");
    for (const e of g.unknownEntities) reasons.push(`"${e}" is not in any fact this sentence cites.`);
    for (const n of g.unknownNumbers) reasons.push(`The number ${n} is not in any fact this sentence cites.`);
    return { type: "flagged", reason: reasons.join(" ") || "Something in this sentence is not supported by its facts." };
  }
  if (s.kind === "body" && s.factIds.length === 0) {
    return { type: "flagged", reason: "It has no source. Choose the facts it comes from, or mark it as your opinion." };
  }
  if (s.kind === "opinion") return { type: "opinion" };
  if (s.factIds.length > 0) return { type: "sourced", count: s.factIds.length };
  return { type: "plain" };
}

/** What stops the email from being sent. The server checks all of this again. */
export function blockingProblems(draft: Draft): string[] {
  const out = draft.lint.errors.map((e) => e.message);
  draft.sentences.forEach((_, i) => {
    const st = sentenceState(draft, i);
    if (st.type === "flagged") out.push(`Sentence ${i + 1} needs attention. ${st.reason}`);
  });
  if (draft.sentences.length === 0) out.push("The email is empty.");
  return out;
}

export type Blocker = { text: string; sentence?: number };

/** Everything that switches Send off, each with the sentence it is about when there is one. */
export function sendBlockers(draft: Draft & { emailClass: EmailClass | null }, mode: SendMode, owner: boolean): Blocker[] {
  const out: Blocker[] = draft.lint.errors.map((e) => ({ text: e.message }));
  draft.sentences.forEach((_, i) => {
    const st = sentenceState(draft, i);
    if (st.type === "flagged") out.push({ text: `Sentence ${i + 1}: ${st.reason}`, sentence: i });
  });
  if (draft.sentences.length === 0) out.push({ text: "The email is empty." });
  if (draft.emailClass === "invalid") out.push({ text: "This address does not work, so the email cannot be sent." });
  if (!mode.demo && !owner) out.push({ text: "Real sends need the owner to be signed in." });
  return out;
}

export function needsConfirmation(d: { emailClass: EmailClass | null; catchAll: boolean | null; toAddress: string | null }): string | null {
  if (!d.toAddress) return "No address was found for this founder. In demo mode you can still see how sending works.";
  if (d.emailClass === "risky") return "This address gave an unclear answer when it was checked. The email may bounce.";
  if (d.emailClass === "guess") return "This address was guessed from the company's usual pattern. It was not confirmed.";
  if (d.catchAll !== false) return d.catchAll ? "This company's mail server accepts every address, so we cannot tell if this one is real." : "We could not test whether this company's mail server accepts every address.";
  return null;
}

export function classMeaning(c: EmailClass | null, catchAll: boolean | null, hasAddress: boolean): string {
  if (!hasAddress) return "No address was found for this founder.";
  const base = {
    verified: "The mail server confirmed this address exists.",
    risky: "The mail server gave an unclear answer. It may bounce.",
    guess: "Built from the company's usual pattern. Not checked.",
    invalid: "This address does not work, so it cannot be used.",
  } as const;
  const text = c ? base[c] : "We do not know how reliable this address is.";
  return catchAll === true ? `${text} The domain accepts every address, so a yes means little.` : text;
}

export function sendLabel(mode: SendMode): string {
  if (!mode.demo) return "Send email";
  return mode.transport === "gmail" ? "Send demo email" : "Simulate send";
}

export function sendExplanation(mode: SendMode): string {
  if (!mode.demo) return "This sends a real email to the founder.";
  return mode.transport === "gmail"
    ? "Demo mode: the email goes to your own demo inbox, not to the founder."
    : "Nothing is delivered. You will see exactly what would have been sent.";
}

export const safeHref = (url: string | undefined): string | null => (url && /^https?:\/\//i.test(url) ? url : null);

/** True for the placeholder (or its masked form) used when no address was found. */
export const isNoAddress = (v: string) => !v.includes("@") || v.endsWith("@");

export function writerLabel(provider: string): string {
  return provider === "template" ? "Written from a template" : `Written by ${provider}`;
}
