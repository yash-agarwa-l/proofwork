/** Candidate address generation. Pure, so it is safe to import anywhere. */

export const PATTERNS = ["{first}.{last}", "{first}", "{first}{last}", "{f}{last}", "{f}.{last}", "{first}_{last}", "{first}{l}", "{last}"] as const;
export type Pattern = (typeof PATTERNS)[number];

/** Prior confidence when nothing was tested. First.last and first lead; the rest sit between 15 and 25. */
export const PRIOR: Record<Pattern, number> = {
  "{first}.{last}": 40, "{first}": 35, "{first}{last}": 25, "{f}{last}": 25, "{f}.{last}": 20, "{first}_{last}": 15, "{first}{l}": 15, "{last}": 15,
};
/** A pattern seen on the company's own pages outranks every prior. */
export const LEARNED_PRIOR = 60;
export const MAX_CANDIDATES = 4;

const SPECIAL: Record<string, string> = { "ø": "o", "ß": "ss", "đ": "d", "ł": "l", "æ": "ae", "œ": "oe", "ð": "d", "þ": "th", "ı": "i" };

/** Lowercase ASCII letters and digits only. Accents are removed, everything else is dropped. */
export function slug(s: string): string {
  return s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[øßđłæœðþı]/g, (c) => SPECIAL[c] ?? "").replace(/[^a-z0-9]/g, "");
}

export interface NameParts { first: string; last?: string | null }
export interface Candidate { address: string; pattern: Pattern; prior: number }

/** Each entry is one spelling of the last name. A compound name gives the joined form first, then its final word. */
function lastVariants(last: string | null | undefined): string[] {
  const words = (last ?? "").split(/[\s-]+/).map(slug).filter(Boolean);
  if (words.length === 0) return [];
  const joined = words.join("");
  const final = words[words.length - 1]!;
  return joined === final ? [joined] : [joined, final];
}

function fill(pattern: Pattern, first: string, last: string): string {
  return pattern.replace("{first}", first).replace("{last}", last).replace("{f}", first.slice(0, 1)).replace("{l}", last.slice(0, 1));
}

/** The local part for one pattern and one spelling, or null if the pattern needs a last name that is missing. */
export function localPart(pattern: Pattern, name: NameParts, variant = 0): string | null {
  const first = slug(name.first);
  if (!first) return null;
  if (!pattern.includes("{last}") && !pattern.includes("{l}")) return variant === 0 ? fill(pattern, first, "") : null;
  const last = lastVariants(name.last)[variant];
  return last ? fill(pattern, first, last) : null;
}

const SAFE_LOCAL = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/**
 * The best candidates for one founder, highest prior first. A learned pattern for the domain goes first.
 * Single-name founders get `{first}` only.
 */
export function generateCandidates(name: NameParts, domain: string, learnedPattern?: string | null, limit = MAX_CANDIDATES): Candidate[] {
  const out = new Map<string, Candidate>();
  const variants = Math.max(1, lastVariants(name.last).length);
  for (const pattern of PATTERNS) {
    for (let v = 0; v < variants; v++) {
      const local = localPart(pattern, name, v);
      if (!local || !SAFE_LOCAL.test(local)) continue;
      const address = `${local}@${domain}`;
      const prior = (pattern === learnedPattern ? LEARNED_PRIOR : PRIOR[pattern]) - v;
      const existing = out.get(address);
      if (!existing || existing.prior < prior) out.set(address, { address, pattern, prior });
    }
  }
  // Array.sort is stable, so equal priors keep the order of PATTERNS.
  return [...out.values()].sort((a, b) => b.prior - a.prior).slice(0, limit);
}

/** Which pattern, if any, turns this founder's name into this local part. */
export function patternOf(local: string, name: NameParts): Pattern | null {
  const l = local.toLowerCase();
  const variants = Math.max(1, lastVariants(name.last).length);
  for (const pattern of PATTERNS) for (let v = 0; v < variants; v++) if (localPart(pattern, name, v) === l) return pattern;
  return null;
}

export const isPattern = (s: string | null | undefined): s is Pattern => PATTERNS.includes(s as Pattern);
