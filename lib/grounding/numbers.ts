// Number extraction for the grounding check. Pure and deterministic.

export type NumberMention = {
  /** Canonical form used to compare: "40", "%40", "o3" (ordinal), "10x". */
  key: string;
  /** The text as written. */
  display: string;
  /** True when the number is directly followed by "minute(s)" or "min(s)". */
  minutes: boolean;
  /** True when it is written with a currency sign or code. */
  money: boolean;
  /** True when the words next to it are about money, so a bare "2 crore" may mean rupees. */
  nearMoney: boolean;
  /** The word right after it, in lower case. */
  unit: string;
  value: number;
};

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const SCALES: Record<string, number> = {
  hundred: 100, thousand: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7, crores: 1e7, million: 1e6, billion: 1e9, dozen: 12,
};
// "second" is left out on purpose: it is mostly a unit of time or a plain adjective.
const ORDINAL_WORDS: Record<string, number> = {
  first: 1, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
  twentieth: 20, thirtieth: 30, fiftieth: 50, hundredth: 100,
};
const SUFFIX: Record<string, number> = {
  k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, cr: 1e7, crore: 1e7, crores: 1e7, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5,
};

const WORD = [...Object.keys(ONES), ...Object.keys(SCALES)].sort((a, b) => b.length - a.length).join("|");
const WORD_SEQ = new RegExp(`(?<![\\p{L}\\p{N}])(?:${WORD})(?:(?:[\\s-]+and)?[\\s-]+(?:${WORD}))*(?![\\p{L}\\p{N}])`, "giu");
const ORDINAL_WORD = new RegExp(`(?<![\\p{L}\\p{N}])(${Object.keys(ORDINAL_WORDS).join("|")})(?![\\p{L}\\p{N}])`, "giu");
const DIGITS = new RegExp(
  "(?<![\\p{L}\\p{N}_])(?<!\\d\\.)(?:(?:rs|inr|usd|eur|gbp)\\.?\\s?|[$\\u20B9\\u20AC\\u00A3]\\s?)?" +
  "(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)" +
  "(?:(%)|\\s?(percent|per\\s?cent|pct)(?![\\p{L}])|(st|nd|rd|th)(?![\\p{L}])|(x)(?![\\p{L}])|(k|mn|bn|cr|m|b)(?![\\p{L}])|\\s(thousand|lakhs?|lacs?|crores?|million|billion)(?![\\p{L}]))?",
  "giu",
);
const PERCENT_AFTER = /^\s*(?:%|percent(?![\p{L}])|per\s?cent(?![\p{L}])|pct(?![\p{L}]))/iu;
const MINUTES_AFTER = /^[\s-]*(?:minutes?|mins?)(?![\p{L}])/iu;
const ONE_UNITS = /^[\s-]*(?:years?|months?|weeks?|days?|hours?|percent|per\s?cent|times?|x)(?![\p{L}])/iu;

const CURRENCY = /^(?:rs|inr|usd|eur|gbp|[$\u20B9\u20AC\u00A3])/iu;
const nextWord = (rest: string) => /^[\s-]*([\p{L}]+)/u.exec(rest)?.[1]?.toLowerCase() ?? "";
const MONEY_TALK = /\b(?:rais(?:e|es|ed|ing)|fund(?:s|ed|ing|raise)?|rounds?|revenue|arr|mrr|invest(?:ed|ment|ors?)?|valu(?:ed|ation)|worth|rupees?|dollars?|stipend|salary)\b/i;

/** Looks at the 3 words before the number and the 2 after it, so another number in the same text does not count. */
const nearMoney = (text: string, start: number, end: number) =>
  MONEY_TALK.test(text.slice(0, start).trim().split(/\s+/).slice(-3).join(" ")) || MONEY_TALK.test(text.slice(end).trim().split(/\s+/).slice(0, 2).join(" "));

/** The same figure, and not a sum of money standing in for a count of something else, or the other way round. */
export function numberSupports(fact: NumberMention, claim: NumberMention): boolean {
  if (fact.key !== claim.key) return false;
  return fact.money === claim.money || (fact.money ? claim : fact).nearMoney;
}

const round = (n: number) => String(Math.round(n * 1e6) / 1e6);

function parseWords(tokens: string[]): number[] {
  const out: number[] = [];
  let total = 0, cur = 0, last: "start" | "ones" | "tens" | "scale" = "start", sawAnd = false, any = false;
  const flush = () => { if (any) out.push(total + cur); total = 0; cur = 0; last = "start"; any = false; };
  for (const t of tokens) {
    if (t === "and") { sawAnd = true; continue; }
    const scale = SCALES[t];
    if (scale !== undefined) {
      if (t === "hundred") cur = (cur || 1) * 100;
      else if (t === "dozen") cur = (cur || 1) * 12;
      else { total += (cur || 1) * scale; cur = 0; }
      last = "scale"; any = true; sawAnd = false;
      continue;
    }
    const n = ONES[t]!;
    const compatible = last === "start" || last === "scale" || (last === "tens" && n < 10 && n > 0);
    if (!compatible || (sawAnd && last !== "scale")) flush();
    cur += n; last = n >= 20 ? "tens" : "ones"; any = true; sawAnd = false;
  }
  flush();
  return out;
}

/** Every number written in the text: digits, separators, percentages, currency, suffixes, ordinals, years and number words. */
export function extractNumbers(text: string): NumberMention[] {
  const out: (NumberMention & { at: number })[] = [];
  const spans: [number, number][] = [];

  for (const m of text.matchAll(DIGITS)) {
    const at = m.index!;
    const [whole, digits, pct, pctWord, ord, ex, sfx, sfxWord] = m;
    const base = Number(digits!.replace(/,/g, ""));
    const rest = text.slice(at + whole.length);
    let key: string, value = base;
    if (pct || pctWord) key = `%${round(base)}`;
    else if (ord) key = `o${round(base)}`;
    else if (ex) key = `${round(base)}x`;
    else {
      const mult = SUFFIX[(sfx ?? sfxWord ?? "").toLowerCase()] ?? 1;
      value = base * mult;
      key = round(value);
    }
    out.push({ key, display: whole.trim(), minutes: MINUTES_AFTER.test(rest), money: CURRENCY.test(whole), nearMoney: nearMoney(text, at, at + whole.length), unit: nextWord(rest), value, at });
    spans.push([at, at + whole.length]);
  }

  for (const m of text.matchAll(WORD_SEQ)) {
    const at = m.index!;
    const raw = m[0];
    if (spans.some(([a, b]) => at < b && at + raw.length > a)) continue;
    const tokens = raw.toLowerCase().split(/[\s-]+/).filter(Boolean);
    const rest = text.slice(at + raw.length);
    const values = parseWords(tokens);
    if (tokens.length === 1 && tokens[0] === "one" && !ONE_UNITS.test(rest)) continue;
    // "one" glued to nothing else is not a number; neither is "no one".
    values.forEach((v, i) => {
      const isLast = i === values.length - 1;
      const pct = isLast && PERCENT_AFTER.test(rest);
      out.push({ key: pct ? `%${round(v)}` : round(v), display: pct ? `${raw.trim()} percent` : raw.trim(), minutes: isLast && MINUTES_AFTER.test(rest), money: false, nearMoney: nearMoney(text, at, at + raw.length), unit: isLast ? nextWord(rest) : "", value: v, at });
    });
    spans.push([at, at + raw.length]);
  }

  for (const m of text.matchAll(ORDINAL_WORD)) {
    const at = m.index!;
    if (spans.some(([a, b]) => at >= a && at < b)) continue;
    out.push({ key: `o${ORDINAL_WORDS[m[1]!.toLowerCase()]}`, display: m[1]!, minutes: false, money: false, nearMoney: false, unit: nextWord(text.slice(at + m[1]!.length)), value: ORDINAL_WORDS[m[1]!.toLowerCase()]!, at });
  }

  return out.sort((a, b) => a.at - b.at).map((m) => ({ key: m.key, display: m.display, minutes: m.minutes, money: m.money, nearMoney: m.nearMoney, unit: m.unit, value: m.value }));
}

/** The ask may offer a call of this many minutes. */
export const ASK_MINUTES = new Set([10, 15, 20, 30]);

/** Numbers that belong to the request itself, such as "15 minutes", "two questions" or "your first design". */
export function isPartOfAsk(n: NumberMention): boolean {
  if (n.key.startsWith("%") || n.money) return false;
  if (n.minutes) return ASK_MINUTES.has(n.value);
  return n.key === "o1" || (n.value <= 5 && /^(?:questions?|things?)$/.test(n.unit));
}
