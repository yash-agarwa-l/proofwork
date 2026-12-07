import type { Sentence } from "@/lib/contracts";

export const OPT_OUT_LINE = "If this isn't useful, just reply 'no' and I won't follow up.";

/**
 * The plain-text email: greeting, body, ask, the proof link, the sign-off, the sender's name and the opt-out line.
 * The sentences never contain the link or the signature; this is the only place they are added.
 */
export function renderBody(sentences: Sentence[], opts: { candidateName: string; proofUrl?: string | null }): string {
  const greeting = sentences.filter((s) => s.kind === "greeting");
  const signoff = sentences.filter((s) => s.kind === "signoff");
  const ask = sentences.filter((s) => s.kind === "ask");
  const middle = sentences.filter((s) => s.kind === "body" || s.kind === "opinion");
  const blocks: string[] = [];
  if (greeting.length) blocks.push(greeting.map((s) => s.text).join(" "));
  if (middle.length) blocks.push(middle.map((s) => s.text).join(" "));
  if (ask.length) blocks.push(ask.map((s) => s.text).join(" "));
  if (opts.proofUrl) blocks.push(`The work I mean, with links: ${opts.proofUrl}`);
  const sign = [...signoff.map((s) => s.text), opts.candidateName.trim()].filter(Boolean);
  if (sign.length) blocks.push(sign.join("\n"));
  blocks.push(OPT_OUT_LINE);
  return blocks.join("\n\n");
}
