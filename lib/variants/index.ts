import type { OutreachDraft, Sentence } from "@/lib/contracts";

export const LIMITS = { linkedin: 300, x: 500 } as const;
export type Channel = keyof typeof LIMITS;

export type Variant = { available: true; text: string; length: number; limit: number; linkIncluded: boolean } | { available: false; reason: string };

type Input = Pick<OutreachDraft, "sentences" | "grounding"> & { proofUrl: string | null };

/** Whole sentences only: the greeting, the strongest body sentences that fit, and the ask. Pure, so the browser can use it too. */
export function buildVariant(input: Input, channel: Channel): Variant {
  const limit = LIMITS[channel];
  const flagged = input.sentences
    .map((s, i) => ({ s, i }))
    .filter(({ s, i }) => input.grounding.some((g) => g.sentenceIndex === i) || (s.kind === "body" && s.factIds.length === 0));
  if (flagged.length > 0) {
    return { available: false, reason: `Sentence ${flagged.map((f) => f.i + 1).join(", ")} ${flagged.length === 1 ? "has" : "have"} no source or an unsupported claim. Fix ${flagged.length === 1 ? "it" : "them"} in the email first, so this text only holds sentences that passed the checks.` };
  }
  const greeting = input.sentences.find((s) => s.kind === "greeting");
  const ask = input.sentences.find((s) => s.kind === "ask");
  if (!ask) return { available: false, reason: "The email has no request in it yet." };

  const join = (parts: Sentence[], link: string | null) => [parts.map((s) => s.text).join(" "), link].filter(Boolean).join("\n\n");
  const frame = (link: string | null) => join([greeting, ask].filter((s): s is Sentence => Boolean(s)), link);

  let link = input.proofUrl;
  let base = [greeting, ask].filter((s): s is Sentence => Boolean(s));
  if (!link || frame(link).length > limit) link = null;
  if (frame(link).length > limit) {
    base = [ask];
    if (frame(link).length > limit) link = null;
    if (join(base, link).length > limit) return { available: false, reason: `The request alone is longer than ${limit} characters.` };
  }

  // Strongest first: more cited facts, then the order in the email. Opinions come last.
  const body = input.sentences.map((s, index) => ({ s, index })).filter(({ s }) => s.kind === "body" || s.kind === "opinion")
    .sort((a, b) => (a.s.kind === "opinion" ? 1 : 0) - (b.s.kind === "opinion" ? 1 : 0) || b.s.factIds.length - a.s.factIds.length || a.index - b.index);
  const chosen: { s: Sentence; index: number }[] = [];
  const order = (extra: { s: Sentence; index: number }[]) => {
    const parts = [...extra].sort((a, b) => a.index - b.index).map((x) => x.s);
    const g = base.find((s) => s.kind === "greeting");
    return join([...(g ? [g] : []), ...parts, ask], link);
  };
  for (const c of body) if (order([...chosen, c]).length <= limit) chosen.push(c);
  const text = order(chosen);
  return { available: true, text, length: text.length, limit, linkIncluded: link !== null };
}

export const x = (handle: string | null | undefined) => (handle && /^@?[A-Za-z0-9_]{1,15}$/.test(handle) ? `https://x.com/${handle.replace(/^@/, "")}` : null);
export const linkedin = (url: string | null | undefined) => (url && /^https:\/\/([a-z]{2,3}\.)?linkedin\.com\//i.test(url) ? url : null);
