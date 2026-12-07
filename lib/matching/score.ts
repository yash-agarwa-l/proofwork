// Pure and browser-safe: no database, environment or Node imports. Pass "today" in.
import { DEFAULT_WEIGHTS, type FactKind, type Goals, type MatchReason, type MatchResult, type Signal, type Stage, type Weights } from "@/lib/contracts";
import { candidateFactId, founderFactId, key, normalize, proofFactId, sameValue, sourceOf, startupFactId } from "@/lib/facts";
import { SECTOR_LABEL, STAGE_LABEL } from "@/lib/labels";

export interface ScoreCandidate {
  facts: { id: string; kind: FactKind; value: string; normalizedValue: string | null }[];
  proof: { id: string; targetRepo: string | null; skills: string[] }[];
  goals: Goals | null;
}

export interface ScoreStartup {
  id: string;
  name: string;
  sector: string | null;
  stage: Stage | null;
  city: string | null;
  remoteOk: boolean | null;
  techTags: string[];
  ossDependencies: string[];
  recentSignal: string | null;
  recentSignalUrl: string | null;
  /** YYYY-MM-DD */
  recentSignalDate: string | null;
  careersLive: boolean | null;
  factSources: Record<string, string>;
}

export interface ScoreFounder {
  id: string;
  fullName: string;
  education: string[];
  priorCompanies: string[];
  communities: string[];
  factSources: Record<string, string>;
  /** 0 to 100. Zero when no address has been found. */
  emailConfidence: number;
  startup: ScoreStartup;
}

export interface SignalBreakdown {
  signal: Signal;
  weight: number;
  value: number;
  /** Points this signal adds to the 0 to 100 score. */
  points: number;
  /** Why it is zero or partial, or what matched. */
  note: string;
}

export interface ScoredMatch extends MatchResult {
  /** False when nothing but timing (or nothing at all) matched. */
  directOverlap: boolean;
  /** Set when there is no direct overlap. */
  note?: string;
  breakdown: SignalBreakdown[];
}

export interface ScoreOptions {
  /** YYYY-MM-DD */
  today: string;
  excludeDeadCareers?: boolean;
}

export const SIGNALS: Signal[] = ["stack", "alumni", "company", "community", "sector", "ossDependency", "timing"];

export function resolveWeights(w?: Partial<Weights> | null): Weights {
  const out = { ...DEFAULT_WEIGHTS };
  for (const s of SIGNALS) {
    const v = w?.[s];
    if (typeof v === "number" && Number.isFinite(v)) out[s] = Math.min(1, Math.max(0, v));
  }
  return out;
}

const DAY = 86_400_000;
const parseDay = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);

/** 1 within 90 days, linear to 0 at 180 days. Future dates count as fresh. */
export function timingValue(signalDate: string, today: string): number {
  const days = Math.floor((parseDay(today) - parseDay(signalDate)) / DAY);
  if (Number.isNaN(days)) return 0;
  if (days <= 90) return 1;
  if (days >= 180) return 0;
  return (180 - days) / 90;
}

const list = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const uniq = <T,>(xs: T[]) => [...new Set(xs)];

interface Hit { value: number; text: string; factIds: string[]; note?: string }
const miss = (note: string): Hit => ({ value: 0, text: "", factIds: [], note });

function candidateIds(c: ScoreCandidate, kind: FactKind, matches: (v: string) => boolean): string[] {
  return c.facts.filter((f) => f.kind === kind && (matches(f.value) || (f.normalizedValue !== null && matches(f.normalizedValue)))).map((f) => candidateFactId(f.id));
}

/** Founder-level list overlap: education, prior companies and communities. */
function listOverlap(c: ScoreCandidate, f: ScoreFounder, kind: "education" | "company" | "community", field: "education" | "prior_companies" | "communities", values: string[], phrase: (names: string) => string): Hit {
  if (!c.facts.some((x) => x.kind === kind)) return miss(`You have no ${kind === "education" ? "college" : kind === "company" ? "past company" : "community"} on file.`);
  const sourced = values.map((v, i) => ({ v, i })).filter(({ i }) => sourceOf(f, field, i));
  if (sourced.length === 0) return miss("No sourced facts of this kind for this founder.");
  const names: string[] = [];
  const ids: string[] = [];
  for (const { v, i } of sourced) {
    const mine = candidateIds(c, kind, (cv) => sameValue(kind, cv, v));
    if (mine.length === 0) continue;
    const name = normalize(kind, v);
    if (!names.includes(name)) names.push(name);
    ids.push(founderFactId(f.id, field, i), ...mine);
  }
  if (names.length === 0) return miss("Nothing in common.");
  return { value: 1, text: phrase(list(names)), factIds: uniq(ids) };
}

function stackHit(c: ScoreCandidate, f: ScoreFounder): Hit {
  const s = f.startup;
  const mine = new Map<string, string[]>();
  const add = (v: string, id: string) => {
    const k = key(normalize("skill", v));
    mine.set(k, [...(mine.get(k) ?? []), id]);
  };
  for (const x of c.facts) if (x.kind === "skill") add(x.value, candidateFactId(x.id));
  for (const p of c.proof) for (const sk of p.skills) add(sk, proofFactId(p.id));
  if (mine.size === 0) return miss("You have no skills on file.");
  const tags: { name: string; i: number }[] = [];
  s.techTags.forEach((t, i) => {
    if (sourceOf(s, "tech_tags", i) && !tags.some((x) => key(normalize("skill", x.name)) === key(normalize("skill", t)))) tags.push({ name: t, i });
  });
  if (tags.length === 0) return miss("No sourced tech stack for this startup.");
  const hits = tags.filter((t) => mine.has(key(normalize("skill", t.name))));
  if (hits.length === 0) return miss("None of their stack is on your list.");
  const value = Math.min(1, hits.length / Math.min(tags.length, 5));
  return {
    value,
    text: `They use ${list(hits.map((h) => normalize("skill", h.name)))}, and so do you`,
    factIds: uniq(hits.flatMap((h) => [startupFactId(s.id, "tech_tags", h.i), ...(mine.get(key(normalize("skill", h.name))) ?? [])])),
    note: `${hits.length} of ${Math.min(tags.length, 5)} counted`,
  };
}

function sectorHit(c: ScoreCandidate, f: ScoreFounder): Hit {
  const s = f.startup;
  const wanted = c.goals?.domains ?? [];
  if (wanted.length === 0) return miss("You have not chosen a sector.");
  if (!s.sector) return miss("No sector on file for this startup.");
  if (!sourceOf(s, "sector")) return miss("The sector has no source.");
  if (!(wanted as string[]).includes(s.sector)) return miss(`They work in ${s.sector}, which is not one you chose.`);
  const label = SECTOR_LABEL[s.sector as keyof typeof SECTOR_LABEL] ?? s.sector;
  const interest = c.facts.filter((x) => x.kind === "interest" && [key(s.sector!), key(label)].includes(key(x.normalizedValue ?? x.value))).map((x) => candidateFactId(x.id));
  return { value: 1, text: `They work in ${label}, a sector you want`, factIds: [startupFactId(s.id, "sector"), ...interest] };
}

const repoKey = (r: string) => key(r.replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, ""));

function ossHit(c: ScoreCandidate, f: ScoreFounder): Hit {
  const s = f.startup;
  const repos = c.proof.filter((p) => p.targetRepo);
  if (repos.length === 0) return miss("None of your proof names a project you contributed to.");
  const deps = s.ossDependencies.map((d, i) => ({ d, i })).filter(({ i }) => sourceOf(s, "oss_dependencies", i));
  if (deps.length === 0) return miss("No sourced open-source dependencies for this startup.");
  const names: string[] = [];
  const ids: string[] = [];
  for (const { d, i } of deps) {
    const mine = repos.filter((p) => repoKey(p.targetRepo!) === repoKey(d));
    if (mine.length === 0) continue;
    names.push(d);
    ids.push(startupFactId(s.id, "oss_dependencies", i), ...mine.map((p) => proofFactId(p.id)));
  }
  if (names.length === 0) return miss("Nothing you worked on is in their dependencies.");
  return { value: 1, text: `Your work on ${list(uniq(names))}, which they depend on`, factIds: uniq(ids) };
}

function timingHit(f: ScoreFounder, today: string): Hit {
  const s = f.startup;
  if (!s.recentSignal || !s.recentSignalDate) return miss("No dated recent news for this startup.");
  if (!(sourceOf(s, "recent_signal") ?? s.recentSignalUrl)) return miss("The recent news has no source.");
  const value = timingValue(s.recentSignalDate, today);
  if (value <= 0) return miss("Their last news is more than 180 days old.");
  return { value, text: `${s.recentSignal}, a reason to write now`, factIds: [startupFactId(s.id, "recent_signal")] };
}

/** Plain-words reason this match was filtered out, or undefined. */
export function excludedBy(c: ScoreCandidate, s: ScoreStartup, opts: ScoreOptions): string | undefined {
  const g = c.goals;
  if (g && g.stages.length > 0 && s.stage && !g.stages.includes(s.stage)) {
    return `Stage is ${STAGE_LABEL[s.stage]}, and you chose ${list(g.stages.map((x) => STAGE_LABEL[x]))}`;
  }
  if (g && g.cities.length > 0 && s.city && !g.cities.some((x) => key(x) === key(s.city!))) {
    if (!(g.remoteOk && s.remoteOk)) return `Based in ${s.city}, and you chose ${list(g.cities)}${g.remoteOk ? " or remote" : ""}`;
  }
  if (opts.excludeDeadCareers && s.careersLive === false) return "Its careers page is no longer live";
  return undefined;
}

function fitNote(c: ScoreCandidate, s: ScoreStartup): string | undefined {
  const g = c.goals;
  if (!g) return undefined;
  const bits: string[] = [];
  if (g.stages.length > 0 && s.stage && g.stages.includes(s.stage)) bits.push(`${STAGE_LABEL[s.stage]} stage`);
  if (g.cities.length > 0 && s.city && g.cities.some((x) => key(x) === key(s.city!))) bits.push(`based in ${s.city}`);
  else if (g.remoteOk && s.remoteOk && g.cities.length > 0) bits.push("open to remote");
  return bits.length > 0 ? `Fits your goals: ${bits.join(", ")}` : undefined;
}

function cmpDesc(a: number, b: number) { return a === b ? 0 : a > b ? -1 : 1; }

export function score(candidate: ScoreCandidate, founders: ScoreFounder[], weights: Partial<Weights> | null | undefined, opts: ScoreOptions): ScoredMatch[] {
  const w = resolveWeights(weights);
  const total = SIGNALS.reduce((a, s) => a + w[s], 0);

  const rows = founders.map((f) => {
    const hits: Record<Signal, Hit> = {
      stack: stackHit(candidate, f),
      alumni: listOverlap(candidate, f, "education", "education", f.education, (n) => `You both studied at ${n}`),
      company: listOverlap(candidate, f, "company", "prior_companies", f.priorCompanies, (n) => `You both worked at ${n}`),
      community: listOverlap(candidate, f, "community", "communities", f.communities, (n) => `You are both part of ${n}`),
      sector: sectorHit(candidate, f),
      ossDependency: ossHit(candidate, f),
      timing: timingHit(f, opts.today),
    };
    const raw = total > 0 ? SIGNALS.reduce((a, s) => a + w[s] * hits[s].value, 0) / total : 0;
    const breakdown: SignalBreakdown[] = SIGNALS.map((s) => ({
      signal: s, weight: w[s], value: hits[s].value, points: total > 0 ? Math.round((w[s] * hits[s].value / total) * 1000) / 10 : 0,
      note: hits[s].value > 0 ? (hits[s].note ? `${hits[s].text} (${hits[s].note})` : hits[s].text) : hits[s].note ?? "",
    }));
    const reasons: MatchReason[] = SIGNALS.filter((s) => hits[s].value > 0)
      .map((s) => ({ signal: s, weight: w[s], value: hits[s].value, text: hits[s].text, factIds: hits[s].factIds }))
      .sort((a, b) => b.weight * b.value - a.weight * a.value);
    const directOverlap = reasons.some((r) => r.signal !== "timing");
    const excluded = excludedBy(candidate, f.startup, opts);
    const note = directOverlap ? undefined : ["No direct overlap", fitNote(candidate, f.startup)].filter(Boolean).join(". ");
    return { f, score: Math.round(raw * 1000) / 10, reasons, directOverlap, note, breakdown, excluded };
  });

  rows.sort((a, b) =>
    Number(Boolean(a.excluded)) - Number(Boolean(b.excluded))
    || cmpDesc(a.score, b.score)
    || cmpDesc(a.f.emailConfidence, b.f.emailConfidence)
    || cmpDesc(a.f.startup.recentSignalDate ? parseDay(a.f.startup.recentSignalDate) : -Infinity, b.f.startup.recentSignalDate ? parseDay(b.f.startup.recentSignalDate) : -Infinity)
    || a.f.fullName.localeCompare(b.f.fullName)
    || a.f.id.localeCompare(b.f.id));

  return rows.map((r, i) => ({
    founderId: r.f.id, startupId: r.f.startup.id, score: r.score, rank: i + 1, reasons: r.reasons,
    directOverlap: r.directOverlap, breakdown: r.breakdown,
    ...(r.note ? { note: r.note } : {}),
    ...(r.excluded ? { excludedBy: r.excluded } : {}),
  }));
}
