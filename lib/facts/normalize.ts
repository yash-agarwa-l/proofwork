import colleges from "@/data/aliases/colleges.json";
import communities from "@/data/aliases/communities.json";
import companies from "@/data/aliases/companies.json";
import skills from "@/data/aliases/skills.json";
import type { FactKind } from "@/lib/contracts";

/** Comparison key: ignores case, accents, "&" vs "and", and punctuation other than + and #. */
export function key(s: string): string {
  return s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
}

function index(map: Record<string, string[]>) {
  const out = new Map<string, string>();
  for (const [canonical, aliases] of Object.entries(map)) for (const a of [canonical, ...aliases]) out.set(key(a), canonical);
  return out;
}

const maps: Partial<Record<FactKind, Map<string, string>>> = {
  education: index(colleges), company: index(companies), skill: index(skills), community: index(communities),
};

/** Aliases that are ordinary words, so they are not searched for inside longer text. */
const MIN_SCAN_LENGTH = 3;

/**
 * Canonical name for a value. Education strings such as "B.Tech, TIET (2025)" are
 * searched for a known college when there is no exact match.
 */
export function normalize(kind: FactKind, value: string): string {
  const map = maps[kind];
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!map) return trimmed;
  const k = key(trimmed);
  const exact = map.get(k);
  if (exact) return exact;
  if (kind === "education") {
    let best: [string, string] | undefined;
    for (const [alias, canonical] of map) {
      if (alias.length >= MIN_SCAN_LENGTH && ` ${k} `.includes(` ${alias} `) && (!best || alias.length > best[0].length)) best = [alias, canonical];
    }
    if (best) return best[1];
  }
  return trimmed;
}

export const sameValue = (kind: FactKind, a: string, b: string) => key(normalize(kind, a)) === key(normalize(kind, b));

/** Every known alias with its canonical name, for dictionary-based extraction. */
export const dictionary = (kind: "education" | "company" | "skill" | "community") => maps[kind]!;
