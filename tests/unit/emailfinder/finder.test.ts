import { describe, expect, it } from "vitest";
import { Finder, pendingFounders, type Budget, type Deps } from "@/lib/emailfinder/finder";
import type { ProbeOutcome, probeRcpt } from "@/lib/emailfinder/smtp";

const outcome = (o: Partial<ProbeOutcome>): ProbeOutcome => ({ result: "unknown", stage: "rcpt", refusedEarly: false, retryable: false, reason: "mock", ms: 1, ...o });
const NAME = { first: "Asha", last: "Rao" };

/** A clock that only moves when the code sleeps. */
function clock() {
  let t = 1_000_000;
  const sleeps: number[] = [];
  return { now: () => t, sleep: async (ms: number) => { sleeps.push(ms); t += ms; }, sleeps, tick: (ms: number) => { t += ms; } };
}

function setup(answer: (address: string) => Partial<ProbeOutcome>, opts: { port25?: boolean; mx?: string[] | null } = {}) {
  const c = clock();
  const seen: string[] = [];
  const probe: typeof probeRcpt = async (o) => { seen.push(o.address); return outcome(answer(o.address)); };
  const deps: Deps = {
    now: c.now, sleep: c.sleep, probe, retryDelayMs: 1,
    lookup: async () => (opts.mx === null ? { hasMx: false, hosts: [] } : { hasMx: true, hosts: opts.mx ?? ["mx.x.test"] }),
  };
  const finder = new Finder({ port25: opts.port25 ?? true, mailFrom: "" }, deps);
  const budget: Budget = { remaining: 50, used: 0 };
  return { finder, budget, seen, c };
}

const isCatchAllProbe = (a: string) => a.startsWith("zq8x-");

describe("finder", () => {
  it("stops after the first accepted address on a non-catch-all domain and verifies it", async () => {
    const { finder, budget, seen } = setup((a) => (isCatchAllProbe(a) ? { result: "rejected" } : a.startsWith("asha.") ? { result: "accepted" } : { result: "rejected" }));
    const d = await finder.profileDomain("x.test", { pattern: null, evidence: null }, budget);
    expect(d.catchAll).toBe(false);
    const f = await finder.findFounder("Asha Rao", NAME, d, budget);
    expect(seen.filter((a) => !isCatchAllProbe(a))).toEqual(["asha.rao@x.test"]);
    expect(f.candidates[0]).toMatchObject({ smtp: "accepted", class: "verified", confidence: 90, chosen: true });
    expect(f.candidates.slice(1).every((c) => c.smtp === "not_tested" && !c.chosen)).toBe(true);
    expect(budget.used).toBe(2);
  });

  it("keeps going past a rejected address and chooses the best", async () => {
    const { finder, budget } = setup((a) => (a.startsWith("asha.rao@") ? { result: "rejected" } : a.startsWith("asha@") ? { result: "accepted" } : isCatchAllProbe(a) ? { result: "rejected" } : { result: "rejected" }));
    const d = await finder.profileDomain("x.test", { pattern: null, evidence: null }, budget);
    const f = await finder.findFounder("Asha Rao", NAME, d, budget);
    expect(f.candidates.map((c) => c.smtp)).toEqual(["rejected", "accepted", "not_tested", "not_tested"]);
    expect(f.candidates.find((c) => c.chosen)?.address).toBe("asha@x.test");
    expect(f.candidates[0]).toMatchObject({ class: "invalid", confidence: 0 });
  });

  it("never verifies on a catch-all domain and does not probe candidates", async () => {
    const { finder, budget, seen } = setup(() => ({ result: "accepted" }));
    const d = await finder.profileDomain("x.test", { pattern: null, evidence: null }, budget);
    expect(d.catchAll).toBe(true);
    const f = await finder.findFounder("Asha Rao", NAME, d, budget);
    expect(seen).toHaveLength(1);
    expect(f.candidates.every((c) => c.class !== "verified" && c.confidence <= 55)).toBe(true);
  });

  it("never verifies when the catch-all test is inconclusive", async () => {
    const { finder, budget, seen } = setup(() => ({ result: "unknown", code: 550, enhanced: "5.7.1" }));
    const d = await finder.profileDomain("x.test", { pattern: null, evidence: null }, budget);
    expect(d.catchAll).toBeNull();
    const f = await finder.findFounder("Asha Rao", NAME, d, budget);
    expect(seen).toHaveLength(1);
    expect(f.candidates.every((c) => c.class !== "verified" && c.smtp === "not_tested")).toBe(true);
  });

  it("treats a server that refuses at the door as unknown for everything on it, never rejected", async () => {
    const { finder, budget, seen } = setup(() => ({ result: "unknown", refusedEarly: true, stage: "banner" }));
    const d = await finder.profileDomain("x.test", { pattern: null, evidence: null }, budget);
    expect(d.refusedEarly).toBe(true);
    const f = await finder.findFounder("Asha Rao", NAME, d, budget);
    expect(seen).toHaveLength(1);
    expect(f.candidates.some((c) => c.smtp === "rejected")).toBe(false);
  });

  it("scores a refusal during a candidate probe as unknown and stops probing that host", async () => {
    const { finder, budget, seen } = setup((a) => (isCatchAllProbe(a) ? { result: "rejected" } : { result: "unknown", refusedEarly: true, stage: "mail" }));
    const d = await finder.profileDomain("x.test", { pattern: null, evidence: null }, budget);
    const f = await finder.findFounder("Asha Rao", NAME, d, budget);
    expect(seen.filter((a) => !isCatchAllProbe(a))).toHaveLength(1);
    expect(f.candidates.map((c) => c.smtp)).toEqual(["unknown", "not_tested", "not_tested", "not_tested"]);
  });

  it("marks results not tested when port 25 is unreachable, without probing", async () => {
    const { finder, budget, seen } = setup(() => ({ result: "accepted" }), { port25: false });
    const d = await finder.profileDomain("x.test", { pattern: "{first}", evidence: "https://x.test/team ({first})" }, budget);
    const f = await finder.findFounder("Asha Rao", NAME, d, budget);
    expect(seen).toHaveLength(0);
    expect(d.port25Tested).toBe(false);
    expect(f.candidates.every((c) => c.smtp === "not_tested")).toBe(true);
    expect(f.candidates[0]).toMatchObject({ address: "asha@x.test", confidence: 60, class: "risky" });
  });

  it("marks every candidate invalid when there is no MX", async () => {
    const { finder, budget, seen } = setup(() => ({ result: "accepted" }), { mx: null });
    const d = await finder.profileDomain("x.test", { pattern: null, evidence: null }, budget);
    const f = await finder.findFounder("Asha Rao", NAME, d, budget);
    expect(seen).toHaveLength(0);
    expect(d.hasMx).toBe(false);
    expect(f.candidates.every((c) => c.class === "invalid" && c.confidence === 0 && !c.chosen)).toBe(true);
  });

  it("waits 2 s between probes on one host", async () => {
    const { finder, budget, c } = setup((a) => (isCatchAllProbe(a) ? { result: "rejected" } : { result: "rejected" }));
    const d = await finder.profileDomain("x.test", { pattern: null, evidence: null }, budget);
    await finder.findFounder("Asha Rao", NAME, d, budget);
    // Catch-all probe, then four candidates: four waits, each topped up to 2000 ms in total.
    expect(c.sleeps.length).toBe(4);
    expect(c.sleeps.every((ms) => ms > 0 && ms <= 2000)).toBe(true);
  });

  it("stops probing when the budget runs out", async () => {
    const { finder, budget, seen } = setup(() => ({ result: "rejected" }));
    const d = await finder.profileDomain("x.test", { pattern: null, evidence: null }, budget);
    budget.remaining = 2;
    await finder.findFounder("Asha Rao", NAME, d, budget);
    expect(seen.length).toBe(3);
    expect(budget.remaining).toBe(0);
  });
});

describe("resume", () => {
  const all = ["A", "B", "C", "D"].map((n, i) => ({ domain: i % 2 ? "b.test" : "a.test", name: n, first: n, last: null, website: null, startup: "S" }));
  it("skips founders already in the results, applies the limit and groups by domain", () => {
    const todo = pendingFounders(all, { "a.test#A": {} });
    expect(todo.map((f) => f.name)).toEqual(["B", "D", "C"]);
    expect(pendingFounders(all, {}, 3).map((f) => f.name)).toEqual(["A", "C", "B"]);
    expect(pendingFounders(all, { "a.test#A": {}, "b.test#B": {}, "a.test#C": {}, "b.test#D": {} })).toEqual([]);
  });
});
