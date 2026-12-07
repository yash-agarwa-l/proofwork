import { describe, expect, it } from "vitest";
import { DEFAULT_WEIGHTS } from "@/lib/contracts";
import type { Founder, Startup } from "@/db/schema";
import { candidateFactRefs, founderFactRefs, proofFactRefs, startupFactRefs } from "@/lib/facts";
import { score, timingValue, type ScoreCandidate, type ScoreFounder, type ScoreStartup } from "@/lib/matching/score";

const SRC = "https://src.example/p";
const TODAY = "2026-12-07";

const cand = (over: Partial<ScoreCandidate> = {}): ScoreCandidate => ({
  facts: [
    { id: "c1", kind: "education", value: "TIET", normalizedValue: null },
    { id: "c2", kind: "skill", value: "Kotlin", normalizedValue: "Kotlin" },
    { id: "c3", kind: "community", value: "Google Summer of Code", normalizedValue: null },
    { id: "c4", kind: "company", value: "Razorpay", normalizedValue: "Razorpay" },
    { id: "c5", kind: "skill", value: "Postgres", normalizedValue: null },
  ],
  proof: [{ id: "p1", targetRepo: "apache/kafka", skills: [] }],
  goals: { roles: [], stages: [], cities: [], remoteOk: true, domains: ["fintech"], wantToLearn: "" },
  ...over,
});

const startup = (over: Partial<ScoreStartup> = {}): ScoreStartup => ({
  id: "s1", name: "Ledgerly", sector: "fintech", stage: "seed", city: "Bengaluru", remoteOk: true,
  techTags: ["Kotlin", "PostgreSQL", "React", "Go"], ossDependencies: ["apache/kafka"], recentSignal: "Raised a seed round", recentSignalUrl: SRC,
  recentSignalDate: "2026-11-20", careersLive: true,
  factSources: { sector: SRC, tech_tags: SRC, oss_dependencies: SRC, recent_signal: SRC }, ...over,
});

const founder = (over: Partial<ScoreFounder> = {}, s: Partial<ScoreStartup> = {}): ScoreFounder => ({
  id: "f1", fullName: "Asha Rao", education: ["Thapar Institute of Engineering & Technology"], priorCompanies: ["Razorpay"], communities: ["GSoC"],
  factSources: { education: SRC, prior_companies: SRC, communities: SRC }, emailConfidence: 80, startup: startup(s), ...over,
});

const one = (c: ScoreCandidate, f: ScoreFounder, w = DEFAULT_WEIGHTS) => score(c, [f], w, { today: TODAY })[0]!;
const only = (signal: string) => ({ stack: 0, alumni: 0, company: 0, community: 0, sector: 0, ossDependency: 0, timing: 0, [signal]: 1 }) as typeof DEFAULT_WEIGHTS;

describe("signals", () => {
  it("scores alumni through aliases and names the canonical college", () => {
    const m = one(cand(), founder(), only("alumni"));
    expect(m.score).toBe(100);
    expect(m.reasons[0]!.text).toBe("You both studied at Thapar Institute of Engineering & Technology");
  });

  it("scores company and community with plain wording", () => {
    const m = one(cand(), founder());
    expect(m.reasons.map((r) => r.text)).toContain("You both worked at Razorpay");
    expect(m.reasons.map((r) => r.text)).toContain("You are both part of GSoC");
  });

  it("scores partial stack overlap against min(tags, 5), with aliases", () => {
    const m = one(cand(), founder(), only("stack"));
    // Kotlin and PostgreSQL (Postgres alias) of min(4,5)=4
    expect(m.score).toBe(50);
    expect(m.reasons[0]!.text).toBe("They use Kotlin and PostgreSQL, and so do you");
  });

  it("caps stack at 1 when many tags match", () => {
    const tags = ["Kotlin", "PostgreSQL", "a", "b", "c", "d", "e"];
    const c = cand({ facts: ["Kotlin", "PostgreSQL", "a", "b", "c", "d"].map((v, i) => ({ id: `k${i}`, kind: "skill" as const, value: v, normalizedValue: null })) });
    const m = one(c, founder({}, { techTags: tags, factSources: { tech_tags: SRC } }), only("stack"));
    expect(m.score).toBe(100);
  });

  it("scores sector from goals and ossDependency from proof", () => {
    expect(one(cand(), founder(), only("sector")).reasons[0]!.text).toBe("They work in Fintech, a sector you want");
    expect(one(cand(), founder(), only("ossDependency")).reasons[0]!.text).toContain("apache/kafka");
    expect(one(cand({ goals: { roles: [], stages: [], cities: [], remoteOk: true, domains: ["ai"], wantToLearn: "" } }), founder(), only("sector")).score).toBe(0);
  });

  it.each([
    ["2026-12-07", 1], ["2026-09-08", 1], // 0 and 90 days
    ["2026-07-25", 0.5], // 135 days
    ["2026-06-10", 0], // 180 days
    ["2026-06-09", 0], // 181 days
  ])("timing decay for %s", (date, expected) => {
    expect(timingValue(date, TODAY)).toBeCloseTo(expected);
  });

  it("scores timing and does not count it as direct overlap", () => {
    const f = founder({ education: [], priorCompanies: [], communities: [] }, { techTags: [], ossDependencies: [], sector: null });
    const m = one(cand(), f);
    expect(m.reasons.map((r) => r.signal)).toEqual(["timing"]);
    expect(m.directOverlap).toBe(false);
    expect(m.note).toMatch(/^No direct overlap/);
  });
});

describe("evidence rules", () => {
  it("does not count facts without a source", () => {
    const m = one(cand(), founder({ factSources: {} }, { factSources: {}, recentSignalUrl: null }));
    expect(m.reasons).toEqual([]);
    expect(m.score).toBe(0);
  });

  it("counts unconfirmed candidate facts", () => {
    expect(one(cand(), founder(), only("company")).score).toBe(100);
  });

  it("shows zero overlap with a lower score and a reason from the goals", () => {
    const c = cand({ goals: { roles: [], stages: ["seed"], cities: ["Bengaluru"], remoteOk: true, domains: [], wantToLearn: "" } });
    const f = founder({ education: ["IIT Madras"], priorCompanies: [], communities: [] }, { techTags: [], ossDependencies: [], recentSignalDate: null, sector: "robotics" });
    const [match, other] = score(c, [f, founder({ id: "f2" })], DEFAULT_WEIGHTS, { today: TODAY });
    expect(other!.founderId).toBe("f1");
    expect(match!.founderId).toBe("f2");
    expect(other!.score).toBeLessThan(match!.score);
    expect(other!.reasons).toEqual([]);
    expect(other!.note).toBe("No direct overlap. Fits your goals: Seed stage, based in Bengaluru");
  });

  it("lists every signal in the breakdown, zeros included, and points add up", () => {
    const m = one(cand(), founder({ education: [] }));
    expect(m.breakdown).toHaveLength(7);
    expect(m.breakdown.find((b) => b.signal === "alumni")!.note).not.toBe("");
    expect(m.breakdown.reduce((a, b) => a + b.points, 0)).toBeCloseTo(m.score, 0);
  });
});

describe("filters", () => {
  const c = (goals: Partial<NonNullable<ScoreCandidate["goals"]>>) => cand({ goals: { roles: [], stages: [], cities: [], remoteOk: false, domains: [], wantToLearn: "", ...goals } });
  it("excludes by stage with a plain reason, and treats an empty list as no filter", () => {
    expect(one(c({ stages: ["series_a"] }), founder()).excludedBy).toBe("Stage is Seed, and you chose Series A");
    expect(one(c({}), founder()).excludedBy).toBeUndefined();
  });
  it("does not exclude an unknown stage or city", () => {
    expect(one(c({ stages: ["series_a"], cities: ["Pune"] }), founder({}, { stage: null, city: null })).excludedBy).toBeUndefined();
  });
  it("excludes by city unless remote is welcome and offered", () => {
    expect(one(c({ cities: ["Pune"] }), founder()).excludedBy).toBe("Based in Bengaluru, and you chose Pune");
    expect(one(c({ cities: ["Pune"], remoteOk: true }), founder()).excludedBy).toBeUndefined();
    expect(one(c({ cities: ["Pune"], remoteOk: true }), founder({}, { remoteOk: false })).excludedBy).toMatch(/Based in Bengaluru/);
    expect(one(c({ cities: ["bengaluru"] }), founder()).excludedBy).toBeUndefined();
  });
  it("applies the dead careers filter only when asked", () => {
    const f = founder({}, { careersLive: false });
    expect(one(cand(), f).excludedBy).toBeUndefined();
    expect(score(cand(), [f], DEFAULT_WEIGHTS, { today: TODAY, excludeDeadCareers: true })[0]!.excludedBy).toMatch(/careers/);
    expect(score(cand(), [founder({}, { careersLive: null })], DEFAULT_WEIGHTS, { today: TODAY, excludeDeadCareers: true })[0]!.excludedBy).toBeUndefined();
  });
  it("puts excluded results last", () => {
    const out = score(c({ stages: ["series_a"] }), [founder(), founder({ id: "f2" }, { id: "s2", stage: "series_a" })], DEFAULT_WEIGHTS, { today: TODAY });
    expect(out.map((m) => m.founderId)).toEqual(["f2", "f1"]);
  });
});

describe("ordering", () => {
  const plain = (id: string, name: string, conf: number, date: string | null) =>
    founder({ id, fullName: name, emailConfidence: conf, education: [], priorCompanies: [], communities: [] }, { id: `s-${id}`, techTags: [], ossDependencies: [], sector: null, recentSignalDate: date, recentSignal: null, recentSignalUrl: null });
  it("breaks ties by email confidence, then recent signal, then name", () => {
    const out = score(cand(), [plain("a", "Zed", 50, "2026-01-01"), plain("b", "Bea", 50, "2026-02-01"), plain("c", "Amy", 50, "2026-02-01"), plain("d", "Max", 90, null)], DEFAULT_WEIGHTS, { today: TODAY });
    expect(out.map((m) => m.founderId)).toEqual(["d", "c", "b", "a"]);
  });
  it("handles all-zero weights without dividing by zero and keeps a stable order", () => {
    const zero = { stack: 0, alumni: 0, company: 0, community: 0, sector: 0, ossDependency: 0, timing: 0 };
    const fs = [plain("a", "Zed", 10, null), plain("b", "Amy", 10, null), founder({ id: "c", emailConfidence: 99 })];
    const out = score(cand(), fs, zero, { today: TODAY });
    expect(out.every((m) => m.score === 0 && Number.isFinite(m.score))).toBe(true);
    expect(out.map((m) => m.founderId)).toEqual(["c", "b", "a"]);
    expect(score(cand(), [...fs].reverse(), zero, { today: TODAY }).map((m) => m.founderId)).toEqual(["c", "b", "a"]);
  });
});

describe("citations", () => {
  it("every factId in every reason exists in the refs the fact helpers produce", () => {
    const startupRow = {
      id: "11111111-1111-4111-8111-111111111111", name: "Ledgerly", oneLiner: "x", description: null, sector: "fintech", stage: "seed" as const, city: "Bengaluru", foundedYear: null,
      techTags: ["Kotlin", "PostgreSQL"], ossDependencies: ["apache/kafka"], recentSignal: "Raised", recentSignalUrl: SRC, recentSignalDate: "2026-11-20",
      factSources: { sector: SRC, tech_tags: SRC, oss_dependencies: SRC }, sourceUrls: [SRC], remoteOk: true, careersLive: true,
    } as unknown as Startup;
    const founderRow = {
      id: "22222222-2222-4222-8222-222222222222", fullName: "Asha Rao", role: "CTO", education: ["Thapar Institute of Engineering & Technology"], priorCompanies: ["Razorpay"],
      communities: ["GSoC"], bio: null, sourceUrls: [SRC], factSources: { education: SRC, prior_companies: SRC, communities: SRC },
    } as unknown as Founder;
    const facts = [
      { id: "c1", kind: "education", value: "TIET", normalizedValue: null }, { id: "c2", kind: "skill", value: "Kotlin", normalizedValue: null },
      { id: "c3", kind: "community", value: "GSoC", normalizedValue: null }, { id: "c4", kind: "company", value: "Razorpay", normalizedValue: null },
    ] as const;
    const candidate: ScoreCandidate = { facts: facts.map((f) => ({ ...f })), proof: [{ id: "p1", targetRepo: "apache/kafka", skills: ["PostgreSQL"] }], goals: cand().goals };
    const sf = founder({ id: founderRow.id, education: founderRow.education, priorCompanies: founderRow.priorCompanies, communities: founderRow.communities, factSources: founderRow.factSources },
      { id: startupRow.id, techTags: startupRow.techTags, ossDependencies: startupRow.ossDependencies, factSources: startupRow.factSources });
    const m = one(candidate, sf);
    expect(m.reasons.map((r) => r.signal).sort()).toEqual(["alumni", "community", "company", "ossDependency", "sector", "stack", "timing"].sort());

    const known = new Set([
      ...candidateFactRefs(candidate.facts.map((f) => ({ ...f, candidateId: "x", source: "cv", sourceSpan: null, sourceUrl: null, confidence: 1, userConfirmed: false, createdAt: new Date() })) as never, { includeUnconfirmed: true }),
      ...proofFactRefs([{ id: "p1", title: "t", url: SRC, summary: "", skills: [], metric: null, targetRepo: null }] as never),
      ...founderFactRefs(founderRow, startupRow), ...startupFactRefs(startupRow),
    ].map((r) => r.id));
    for (const r of m.reasons) {
      expect(r.factIds.length).toBeGreaterThan(0);
      for (const id of r.factIds) expect(known, `${r.signal}: ${id}`).toContain(id);
      if (r.signal !== "timing" && r.signal !== "sector") expect(r.factIds.some((id) => id.startsWith("candidate:") || id.startsWith("proof:"))).toBe(true);
    }
  });
});
