import type { ComposedEmail, ComposeInput, FactRef, MatchReason, OutreachMode, ProofKind, Sentence } from "@/lib/contracts";
import { key } from "@/lib/facts";
import { checkGrounding } from "@/lib/grounding/check";
import { equivalentKeys } from "@/lib/grounding/entities";
import { lintText, MAX_BODY_WORDS, MAX_SUBJECT_CHARS, wordCount } from "@/lib/lint";
import type { ComposeContext } from "./input";

/**
 * The deterministic email: no model, no randomness. Every body sentence is built from the text of the facts it cites,
 * so it passes the grounding check and the linter. A sentence that would not is left out; only the template does this.
 */

export type TemplateContext = ComposeContext & {
  /** Proof items by fact id. Without it the title is read from the start of the fact text. */
  proofDetails?: Record<string, { title: string; kind: ProofKind; summary: string; metric: string | null; targetRepo: string | null }>;
};

const has = (hay: string, needle: string) => needle !== "" && ` ${hay} `.includes(` ${needle} `);
const sameName = (a: string, b: string) => {
  const [ka, kb] = [key(a), key(b)];
  return ka === kb || equivalentKeys(ka).some((x) => x === kb) || equivalentKeys(kb).includes(ka);
};

/** What is left of a fact once the standard wording around its value is removed. */
function valueOf(f: FactRef): string {
  let v = f.text.trim();
  if (f.owner === "candidate") v = v.replace(/^(?:Studied at|Worked at|Works with|Interested in|Part of) /, "");
  else v = v.replace(/^.+? (?:studied at|worked at|is part of|uses|depends on|works in) /, "");
  const paren = /^(.*?) \((.+)\)$/.exec(v);
  if (paren && f.owner === "candidate") v = paren[2]!;
  return v.replace(/[.\s]+$/, "");
}

const clip = (s: string, max: number) => {
  if (s.length <= max) return s;
  const cut = s.slice(0, max).replace(/\s+\S*$/, "");
  return (cut || s.slice(0, max)).replace(/[\s,;:.-]+$/, "");
};

function reasonSentence(r: MatchReason, byId: Map<string, FactRef>, ctx: TemplateContext): Sentence | null {
  const cited = r.factIds.map((id) => byId.get(id)).filter((f): f is FactRef => Boolean(f));
  const cand = cited.find((f) => f.owner === "candidate");
  const founder = cited.find((f) => f.owner === "founder");
  const startup = cited.find((f) => f.owner === "startup");
  const proof = cited.find((f) => f.owner === "proof");
  const citedKeys = cited.map((f) => key(f.text));
  const S = citedKeys.some((c) => has(c, key(ctx.startupName))) ? ctx.startupName : "your team";
  const out = (text: string): Sentence => ({ text, kind: "body", factIds: r.factIds.filter((id) => byId.has(id)) });

  switch (r.signal) {
    case "alumni":
    case "company":
    case "community": {
      if (!cand || !founder) return null;
      const [cv, fv] = [valueOf(cand), valueOf(founder)];
      if (!cv || !fv) return null;
      const same = sameName(cv, fv);
      if (r.signal === "alumni") return out(same ? `We both studied at ${fv}.` : `I studied at ${cv}, and you studied at ${fv}.`);
      if (r.signal === "company") return out(same ? `We have both worked at ${fv}.` : `I worked at ${cv}, and you worked at ${fv}.`);
      return out(same ? `We are both part of ${fv}.` : `I am part of ${cv}, and you are part of ${fv}.`);
    }
    case "stack": {
      if (!startup) return null;
      const tv = valueOf(startup);
      if (!tv) return null;
      if (cand) {
        const cv = valueOf(cand);
        return out(sameName(cv, tv) ? `I also work with ${tv}, which I saw ${S} uses.` : `I work with ${cv}, and I saw that ${S} uses ${tv}.`);
      }
      return proof ? out(`Something I built uses ${tv}, which I saw ${S} uses too.`) : null;
    }
    case "ossDependency": {
      if (!startup || !proof) return null;
      const dep = valueOf(startup);
      return dep ? out(`I have worked on ${dep}, which ${S} depends on.`) : null;
    }
    case "sector": {
      if (!startup) return null;
      const sector = valueOf(startup);
      if (!sector) return null;
      return cand ? out(`I am interested in ${valueOf(cand)}, and ${S} works in ${sector}.`) : out(`${S} working in ${sector} caught my eye.`);
    }
    case "timing": {
      if (!startup) return null;
      const news = clip(startup.text.replace(/\s*\([^)]*\)\s*$/, "").replace(/[.\s]+$/, ""), 140);
      return news ? out(`I saw the recent news: ${news}.`) : null;
    }
    default:
      return null;
  }
}

const tidy = (s: string) => s.replace(/["!]/g, "").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");
/** "A dashboard" becomes "a dashboard" after a colon. "AI tools" and "Kafka patch" keep their capitals. */
const afterColon = (s: string) => s.replace(/^(A|An|The|Shared|Cut|Notes|Small|Simple) /, (m) => m.toLowerCase());

/** What the work is, then its result. Both come from the proof item they cite. */
function proofSentences(input: ComposeInput, ctx: TemplateContext, limit: number): Sentence[] {
  const p = input.proof[0];
  if (!p) return [];
  const d = ctx.proofDetails?.[p.id];
  const title = clip(tidy(d?.title ?? p.text.split(". ")[0] ?? ""), limit);
  if (!title) return [];
  const summary = d ? clip(tidy(d.summary), limit * 2) : "";
  const about = summary ? `: ${afterColon(summary)}` : "";
  const lead: Record<ProofKind, string> = {
    repo: `I built ${title}${about}.`,
    launch: `I launched ${title}${about}.`,
    pr: `My change "${title}" was merged${d?.targetRepo ? ` into ${d.targetRepo}` : ""}${about}.`,
    writing: `I wrote "${title}"${about}.`,
    talk: `I gave a talk, "${title}"${about}.`,
    award: `One result of my work: ${title}${summary ? `. ${summary}` : ""}.`,
    metric: `One result of my work: ${title}${summary ? `. ${summary}` : ""}.`,
  };
  const out: Sentence[] = [{ text: d ? lead[d.kind] : `One piece of my work is "${title}".`, kind: "body", factIds: [p.id] }];
  const metric = d?.metric ? clip(tidy(d.metric), limit) : "";
  if (metric && !key(summary).includes(key(metric))) out.push({ text: `The result: ${afterColon(metric)}.`, kind: "body", factIds: [p.id] });
  return out;
}

/** At most one sentence that quotes up to 12 words of something the founder wrote, exactly. */
function noteSentence(input: ComposeInput): Sentence | null {
  for (const f of input.founderFacts) {
    if (!f.id.startsWith("note:")) continue;
    const text = f.text.slice(f.text.indexOf(" wrote: ") + " wrote: ".length);
    const words = (t: string) => t.split(/\s+/).filter(Boolean);
    // Whole sentences when they fit. A cut quote says so.
    let quote = "";
    for (const part of text.split(/(?<=[.?])\s+/)) {
      if (words(`${quote} ${part}`).length > 12) break;
      quote = `${quote} ${part}`.trim();
    }
    quote = quote ? quote.replace(/[.\s]+$/, "") : `${words(text).slice(0, 12).join(" ").replace(/[.,;:\s]+$/, "")}…`;
    if (!quote || /["!\n]/.test(quote)) continue;
    return { text: `I read what you wrote: "${quote}".`, kind: "body", factIds: [f.id] };
  }
  return null;
}

function fallbackSentence(input: ComposeInput, ctx: TemplateContext): Sentence | null {
  const startupFact = input.founderFacts.find((f) => f.owner === "startup" && /one_liner$/.test(f.id.split(":")[2] ?? ""));
  if (startupFact) {
    const line = startupFact.text.replace(new RegExp(`^${ctx.startupName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*`), "").replace(/[.\s]+$/, "");
    return { text: `I read this about ${ctx.startupName}: "${clip(line.replace(/"/g, ""), 140)}".`, kind: "body", factIds: [startupFact.id] };
  }
  const nameFact = input.founderFacts.find((f) => f.owner === "founder" && /:name$/.test(f.id));
  return nameFact ? { text: `I saw that you are a founder of ${ctx.startupName}.`, kind: "body", factIds: [nameFact.id] } : null;
}

const asks: Record<OutreachMode, (s: string) => string> = {
  advice: (s) => `Would you be open to a 15 minute call, so I can ask for your advice on joining a team like ${s}?`,
  apply: (s) => `Would you be open to a 15 minute call about an engineering role at ${s}?`,
  build: (s) => `Would you be open to a 15 minute call where I show you a small thing I could build for ${s}?`,
  referral: (s) => `Could you point me to the right person to talk to about engineering at ${s}?`,
};

/** Three distinct subjects of at most 60 characters. */
export function templateSubjects(mode: OutreachMode, startupName: string): [string, string, string] {
  const S = startupName.trim() && startupName.trim().length <= 24 ? startupName.trim() : "your team";
  const sets: Record<OutreachMode, [string, string, string]> = {
    advice: [`Could I ask your advice about ${S}?`, `Advice on engineering at ${S}`, `Your advice on joining ${S}`],
    apply: [`Interested in working at ${S}`, `Engineering role at ${S}`, `Joining the ${S} team`],
    build: [`A small idea for ${S}`, `Something I could build for ${S}`, `Can I show you an idea for ${S}?`],
    referral: [`Who should I talk to at ${S}?`, `The right person at ${S}`, `A pointer for ${S} engineering`],
  };
  return sets[mode].map((s) => clip(s, MAX_SUBJECT_CHARS)) as [string, string, string];
}

export function templateEmail(input: ComposeInput, ctx: TemplateContext): ComposedEmail {
  const facts = [...input.candidateFacts, ...input.founderFacts, ...input.proof];
  const byId = new Map(facts.map((f) => [f.id, f]));
  const greeting: Sentence = { text: ctx.founderFirstName ? `Hi ${ctx.founderFirstName},` : "Hi,", kind: "greeting", factIds: [] };
  const ask: Sentence = { text: asks[input.mode](ctx.startupName || "your team"), kind: "ask", factIds: [] };
  const signoff: Sentence = { text: "Thanks for your time,", kind: "signoff", factIds: [] };

  const fromReasons: Sentence[] = [];
  for (const r of input.reasons) {
    if (fromReasons.length >= 2) break;
    const s = reasonSentence(r, byId, ctx);
    if (s) fromReasons.push(s);
  }
  const note = noteSentence(input);
  const middle = note ? [note, ...fromReasons] : fromReasons.length > 0 ? fromReasons : [fallbackSentence(input, ctx)].filter((s): s is Sentence => s !== null);

  const assemble = (titleLimit: number) => {
    return [greeting, ...middle, ...proofSentences(input, ctx, titleLimit), ask, signoff];
  };
  // Shorten the proof title until the whole email fits, then vet each body sentence on its own.
  let sentences = assemble(90);
  for (const limit of [60, 40, 24]) {
    if (wordCount(sentences.map((s) => s.text).join(" ")) <= MAX_BODY_WORDS) break;
    sentences = assemble(limit);
  }
  const report = checkGrounding({
    sentences, facts, knownEntities: [],
    context: { founderName: ctx.founderName, startupName: ctx.startupName, candidateName: ctx.candidateName },
  });
  const flagged = new Set(report.map((r) => r.sentenceIndex));
  sentences = sentences.filter((s, i) => !(s.kind === "body" && (flagged.has(i) || lintText(s.text).errors.length > 0)));

  return { subjectOptions: templateSubjects(input.mode, ctx.startupName), sentences, ask: ask.text };
}
