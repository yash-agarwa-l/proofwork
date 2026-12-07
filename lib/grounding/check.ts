// Deterministic grounding check. No model is involved.
//
// Known limits:
// - A lowercase name that is not in the known set ("razorpay" typed in lower case) is not caught; known names are matched in any case.
// - The first word of a sentence is not treated as a name unless it is all caps or mixed case ("GitHub"), so an unknown name that opens a sentence is missed.
// - Names are compared by words, so a fact that mentions "Kafka" supports any sentence that says "Kafka", even if the claim around it is wrong.
// - Meaning is not checked: "led" versus "joined" passes if the names and numbers match.
// - Number words are found only in singular scale form ("hundred", not "hundreds"), and "second" is not read as an ordinal. "one" counts only before a unit.
// - A percent figure must be written as a percent in the fact; a plain 40 does not support "40%".
// - A bare figure and a sum of money match only when the words next to the bare figure are about money.
// - Dates are numbers: "20 November" needs a 20 in a cited fact, but the month name is not checked.
// - Stage claims are matched by pattern: "early-stage", "growth stage" and "funded" alone are not detected.
// - Alias groups come from the data in data/aliases, so "Instagram" and "Meta" count as the same entity.
// - Acronyms such as PR, CV or API, and weekday names, are treated as ordinary words.
import { key } from "@/lib/facts";
import type { FactRef, GroundingReport, Sentence } from "@/lib/contracts";
import { capitalisedPhrases, equivalentKeys, stageClaims, stageSet } from "./entities";
import { extractNumbers, isPartOfAsk, numberSupports } from "./numbers";

export type GroundingContext = { founderName?: string; startupName?: string; candidateName?: string };

export type GroundingInput = {
  sentences: Sentence[];
  facts: FactRef[];
  /** Startup, founder, college, company, community and proof names, with aliases. */
  knownEntities: string[];
  /** Optional. When missing, the founder and startup are read from the founder's name fact. */
  context?: GroundingContext;
};

const has = (haystack: string, needle: string) => needle !== "" && ` ${haystack} `.includes(` ${needle} `);
const ORDINARY_KEYS = new Set(["the", "and", "for", "you", "your", "new", "now", "all", "one", "can", "go", "ask"]);

function deriveContext(facts: FactRef[], given?: GroundingContext): GroundingContext {
  const out = { ...given };
  const name = facts.find((f) => f.owner === "founder" && /:name$/.test(f.id));
  const m = name && /^(.+?) is a founder of (.+)$/.exec(name.text);
  if (m) { out.founderName ??= m[1]; out.startupName ??= m[2]; }
  return out;
}

/** Entities in one sentence, as written: known names first, then names the known set does not have, then funding claims. */
function entitiesIn(text: string, known: Map<string, string>) {
  const { claims, masked } = stageClaims(text);
  const textKey = key(masked);
  const found = new Map<string, { display: string; stage?: string }>();
  for (const [k, original] of known) if (has(textKey, k)) found.set(k, { display: original });
  // Keep the longest names: "Google" inside "Google Summer of Code" is not a second entity.
  for (const k of [...found.keys()]) if ([...found.keys()].some((o) => o !== k && o.length > k.length && has(o, k))) found.delete(k);
  for (const phrase of capitalisedPhrases(masked)) {
    const k = key(phrase);
    if (k === "" || found.has(k) || [...found.keys()].some((o) => has(o, k))) continue;
    found.set(k, { display: phrase });
  }
  const knownKeys = new Set(known.keys());
  return {
    names: [...found].map(([k, v]) => ({ key: k, display: v.display, known: knownKeys.has(k) })),
    stages: claims,
  };
}

export function checkGrounding({ sentences, facts, knownEntities, context }: GroundingInput): GroundingReport {
  const byId = new Map(facts.map((f) => [f.id, f]));
  const keyed = new Map(facts.map((f) => [f.id, { key: key(f.text), text: f.text }]));
  const known = new Map<string, string>();
  for (const e of knownEntities) {
    const k = key(e);
    if (k.length >= 2 && !ORDINARY_KEYS.has(k) && !/^\d+$/.test(k) && !known.has(k)) known.set(k, e);
  }
  const ctx = deriveContext(facts, context);
  const nameKeys = (...names: (string | undefined)[]) => names.flatMap((n) => (n ? [key(n), ...key(n).split(" ")] : [])).filter(Boolean);

  const report: GroundingReport = [];
  // Models often write "15‑minute" with a special hyphen, or use special spaces.
  const plain = (t: string) => t.replace(/[\u2010-\u2012]/g, "-").replace(/[\u00a0\u202f\u2009]/g, " ");
  sentences.map((s) => ({ ...s, text: plain(s.text) })).forEach((s, sentenceIndex) => {
    const cited = s.factIds.map((id) => byId.get(id));
    const missing = cited.some((f) => f === undefined);
    const valid = s.factIds.filter((id) => byId.has(id));
    const unsourced = s.kind === "body" && (s.factIds.length === 0 || missing);

    const citedKeys = valid.map((id) => keyed.get(id)!.key);
    const citedText = valid.map((id) => keyed.get(id)!.text).join(" \n ");
    const allowedNames = s.kind === "greeting" ? nameKeys(ctx.founderName)
      : s.kind === "ask" ? nameKeys(ctx.founderName, ctx.startupName)
      : s.kind === "signoff" ? nameKeys(ctx.candidateName) : [];

    const { names, stages } = entitiesIn(s.text, known);
    const unknownEntities: string[] = [];
    const supportedName = (k: string, known: boolean) =>
      citedKeys.some((c) => equivalentKeys(k).some((alt) => has(c, alt))) || allowedNames.some((a) => has(a, k) || a === k)
      // Without a stated candidate name, an unknown name in the sign-off is taken to be the candidate's own.
      || (s.kind === "signoff" && !ctx.candidateName && !known);
    for (const n of names) {
      if (supportedName(n.key, n.known)) continue;
      // "Kotlin & Java" and "Go-Python" are two names. Each part has to be supported, and only the parts that are not are reported.
      const parts = n.display.split(/\s+&\s+|[-/]/).filter(Boolean);
      if (parts.length > 1) unknownEntities.push(...parts.filter((p) => !supportedName(key(p), false)));
      else unknownEntities.push(n.display);
    }
    const citedStages = stageSet(citedText);
    const seen = new Set<string>();
    for (const c of stages) {
      if (citedStages.has(c.canonical) || seen.has(c.canonical)) continue;
      seen.add(c.canonical);
      unknownEntities.push(c.display);
    }

    const inFacts = valid.flatMap((id) => extractNumbers(keyed.get(id)!.text));
    const unknownNumbers: string[] = [];
    for (const n of extractNumbers(s.text)) {
      if (inFacts.some((f) => numberSupports(f, n))) continue;
      if (s.kind === "ask" && isPartOfAsk(n)) continue;
      unknownNumbers.push(n.display);
    }

    if (unsourced || unknownEntities.length > 0 || unknownNumbers.length > 0) {
      report.push({ sentenceIndex, unknownEntities: [...new Set(unknownEntities)], unknownNumbers: [...new Set(unknownNumbers)], unsourced });
    }
  });
  return report;
}
