// Entity and funding-stage extraction for the grounding check. Pure and deterministic.
import { dictionary, key } from "@/lib/facts";

export type StageClaim = { canonical: string; display: string };

/** Funding-stage claims in any letter case: "series a", "Series-B", "seed round", "pre-seed", "YC W24", "unicorn". */
export function stageClaims(text: string): { claims: StageClaim[]; masked: string } {
  const claims: StageClaim[] = [];
  let masked = text;
  const take = (re: RegExp, canon: (m: RegExpMatchArray) => string[]) => {
    masked = masked.replace(re, (...args) => {
      const groups = args.slice(0, -2) as string[];
      const m = Object.assign(groups, { index: 0 }) as unknown as RegExpMatchArray;
      for (const c of canon(m)) claims.push({ canonical: c, display: groups[0]!.trim() });
      return " ".repeat(groups[0]!.length);
    });
  };
  take(/(?<![\p{L}\p{N}])series[\s-]*([a-h])(?![\p{L}\p{N}])/giu, (m) => [`series_${m[1]!.toLowerCase()}`]);
  take(/(?<![\p{L}\p{N}])pre[\s-]?seed(?![\p{L}\p{N}])/giu, () => ["pre_seed"]);
  take(/(?<![\p{L}\p{N}])seed(?=[\s-]+(?:round|stage|funding|funded|investment|investors?|capital|backed|startup|company|money|raise))/giu, () => ["seed"]);
  take(/(?<![\p{L}\p{N}])(?:yc|y[\s-]?combinator)(?:[\s-]*([wsfx])[\s-]?(\d{2,4}))?(?![\p{L}\p{N}])/giu, (m) =>
    m[1] && m[2] ? ["yc", `yc_${m[1].toLowerCase()}${m[2].slice(-2)}`] : ["yc"]);
  take(/(?<![\p{L}\p{N}])(unicorn|decacorn|ipo|bootstrapped|venture[\s-]backed)(?![\p{L}\p{N}])/giu, (m) => [m[1]!.toLowerCase().replace(/[\s-]/g, "_")]);
  return { claims, masked };
}

export const stageSet = (text: string) => new Set(stageClaims(text).claims.map((c) => c.canonical));

// Capitalised words that are ordinary English or salutations, so they are not names.
const ORDINARY = new Set(`hi hello hey dear thanks thank best regards cheers sincerely warmly yours also the a an and or but so if in on at of to for with
i would could can will shall should may might must do does did is are was were be been my your you we they he she it this that these those there here what
when where why how who which please yes no not just then than thus however although though because since while until after before during about from by as
into over under again once ok monday tuesday wednesday thursday friday saturday sunday`.split(/\s+/));
// Acronyms that are everyday words in an email, not names of organisations.
const ORDINARY_ACRONYMS = new Set(["pr", "prs", "cv", "api", "apis", "ok", "id", "ui", "ux", "faq", "dm", "fyi", "ps", "url", "ci", "asap", "eta", "eod", "tbd", "okay"]);
const CONNECTORS = new Set(["of", "for", "the", "de", "la", "van", "von"]);

type Token = { text: string; start: number; end: number; atSentenceStart: boolean };

function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(/[\p{L}][\p{L}\p{N}+#]*(?:['’\-][\p{L}\p{N}+#]+)*/gu)) {
    const start = m.index!;
    const before = text.slice(0, start).replace(/[\s"'“”‘’()[\]*_-]+$/u, "");
    out.push({ text: m[0].replace(/['’]s$/i, ""), start, end: start + m[0].length, atSentenceStart: before === "" || /[.!?]$/.test(before) });
  }
  return out;
}

const isBrandCase = (t: string) => /^\p{Ll}+\p{Lu}/u.test(t) || /^\p{Lu}{2,}/u.test(t) || /^\p{Lu}\p{L}*\p{Lu}/u.test(t);

/** Names that are not in the known set: capitalised phrases and mid-sentence capitalised words that are not ordinary English. */
export function capitalisedPhrases(text: string): string[] {
  const tokens = tokenize(text);
  const ent = tokens.map((t) => {
    const lower = t.text.toLowerCase();
    if (t.text.length < 2 || ORDINARY.has(lower) || ORDINARY_ACRONYMS.has(lower)) return false;
    if (/^I['’]/.test(t.text)) return false;
    const capital = /^\p{Lu}/u.test(t.text) || isBrandCase(t.text);
    if (!capital) return false;
    return !t.atSentenceStart || isBrandCase(t.text);
  });
  const gapOk = (a: Token, b: Token) => /^(?:\s+|\s*&\s*)$/.test(text.slice(a.end, b.start));
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!ent[i]) continue;
    let last = i;
    for (let j = i + 1; j < tokens.length; ) {
      if (ent[j] && gapOk(tokens[j - 1]!, tokens[j]!)) { last = j; j++; continue; }
      let k = j;
      while (k < tokens.length && k - j < 2 && CONNECTORS.has(tokens[k]!.text.toLowerCase()) && gapOk(tokens[k - 1]!, tokens[k]!)) k++;
      if (k > j && k < tokens.length && ent[k] && gapOk(tokens[k - 1]!, tokens[k]!)) { last = k; j = k + 1; continue; }
      break;
    }
    out.push(text.slice(tokens[i]!.start, tokens[last]!.end).replace(/['’]s\b/gi, ""));
    i = last;
  }
  return out;
}

// Alias groups: every spelling of a college, company, community or skill, so "TIET" and its full name are the same entity.
let groups: Map<string, string[]> | undefined;
function aliasGroups() {
  if (groups) return groups;
  const byCanonical = new Map<string, Set<string>>();
  for (const kind of ["education", "company", "community", "skill"] as const) {
    for (const [alias, canonical] of dictionary(kind)) {
      const c = key(canonical);
      const set = byCanonical.get(c) ?? new Set([c]);
      set.add(alias);
      byCanonical.set(c, set);
    }
  }
  groups = new Map();
  for (const set of byCanonical.values()) {
    const list = [...set];
    for (const k of list) groups.set(k, [...new Set([...(groups.get(k) ?? []), ...list])]);
  }
  return groups;
}

/** Every key that means the same as this entity. */
export const equivalentKeys = (k: string): string[] => aliasGroups().get(k) ?? [k];
