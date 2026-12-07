import { describe, expect, it } from "vitest";
import { classOf, describeEvidence, scoreCandidate, type ScoreInput } from "@/lib/emailfinder/scoring";

const base: ScoreInput = { hasMx: true, smtp: "not_tested", catchAll: null, domainTested: false, matchesLearned: false, prior: 40 };
const s = (o: Partial<ScoreInput>) => scoreCandidate({ ...base, ...o });

describe("classes", () => {
  it.each([[100, "verified"], [95, "verified"], [80, "verified"], [79, "risky"], [50, "risky"], [49, "guess"], [1, "guess"], [0, "invalid"]] as const)("%i is %s", (n, c) => {
    expect(classOf(n)).toBe(c);
  });
});

describe("confidence", () => {
  it("is 0 without MX, when rejected, or on a disposable domain", () => {
    expect(s({ hasMx: false })).toEqual({ confidence: 0, class: "invalid" });
    expect(s({ smtp: "rejected", domainTested: true, catchAll: false })).toEqual({ confidence: 0, class: "invalid" });
    expect(s({ disposable: true })).toEqual({ confidence: 0, class: "invalid" });
  });

  it("is 90 when accepted on a confirmed non-catch-all domain, and 95 with the learned pattern", () => {
    expect(s({ smtp: "accepted", domainTested: true, catchAll: false })).toEqual({ confidence: 90, class: "verified" });
    expect(s({ smtp: "accepted", domainTested: true, catchAll: false, matchesLearned: true, prior: 60 })).toEqual({ confidence: 95, class: "verified" });
  });

  it("never verifies on a catch-all or inconclusive domain, and caps at 55", () => {
    for (const catchAll of [true, null]) {
      for (const smtp of ["accepted", "unknown", "not_tested"] as const) {
        const r = s({ smtp, domainTested: true, catchAll, matchesLearned: true, prior: 60 });
        expect(r.confidence).toBeLessThanOrEqual(55);
        expect(r.class).not.toBe("verified");
      }
    }
    expect(s({ smtp: "accepted", domainTested: true, catchAll: true, prior: 40 }).confidence).toBe(40);
  });

  it("scores unknown like not tested", () => {
    expect(s({ smtp: "unknown", domainTested: true, catchAll: false, prior: 35 }).confidence).toBe(35);
    expect(s({ smtp: "not_tested", prior: 35 }).confidence).toBe(35);
  });

  it("gives not tested 60 for the learned pattern and the prior otherwise", () => {
    expect(s({ matchesLearned: true, prior: 60 })).toEqual({ confidence: 60, class: "risky" });
    expect(s({ prior: 40 })).toEqual({ confidence: 40, class: "guess" });
    expect(s({ prior: 15 })).toEqual({ confidence: 15, class: "guess" });
  });

  it("never returns verified without an accepted probe on a non-catch-all domain", () => {
    for (const smtp of ["accepted", "rejected", "unknown", "not_tested"] as const)
      for (const catchAll of [true, false, null])
        for (const domainTested of [true, false])
          for (const matchesLearned of [true, false]) {
            const r = s({ smtp, catchAll, domainTested, matchesLearned, prior: 60 });
            if (r.class === "verified") expect({ smtp, catchAll, domainTested }).toEqual({ smtp: "accepted", catchAll: false, domainTested: true });
          }
  });
});

describe("evidence", () => {
  it("describes without printing an address", () => {
    const t = describeEvidence({ ...base, smtp: "accepted", domainTested: true, catchAll: false, matchesLearned: true, pattern: "{first}", patternEvidence: "https://x.test/team ({first})" });
    expect(t).toContain("not catch-all");
    expect(t).toContain("https://x.test/team");
    expect(t).not.toContain("@");
    expect(describeEvidence({ ...base, hasMx: false, pattern: "{first}" })).toBe("no MX record");
  });
});
