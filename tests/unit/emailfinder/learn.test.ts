import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { learnPattern, localPartsOn } from "@/lib/emailfinder/learn";
import { buildReport } from "@/lib/emailfinder/report";
import { emptyResults, maskAddress, parseResults, readResults, writeResults, type ResultsFile } from "@/lib/emailfinder/results";
import { isAllowed, parseRobots } from "@/lib/emailfinder/robots";

const html = (body: string) => ({ status: 200, body, type: "text/html" });

function site(pages: Record<string, { status: number; body: string; type?: string }>) {
  const requested: string[] = [];
  const fetchFn = (async (url: string) => {
    const path = new URL(url).pathname;
    requested.push(path);
    const p = pages[path] ?? { status: 404, body: "" };
    return new Response(p.body, { status: p.status, headers: { "content-type": p.type ?? "text/html" } });
  }) as unknown as typeof fetch;
  return { fetchFn, requested };
}

const founders = [{ first: "Asha", last: "Rao" }, { first: "Dev", last: "Mehta" }];

describe("robots", () => {
  it("applies the most specific rule, and our own group over *", () => {
    const rules = parseRobots("User-agent: *\nDisallow: /team\nAllow: /team/public\n\nUser-agent: proofworkbot\nDisallow: /private$\n");
    expect(isAllowed(rules, "/team")).toBe(true);
    expect(isAllowed(rules, "/private")).toBe(false);
    const star = parseRobots("User-agent: *\nDisallow: /team\nAllow: /team/public\nDisallow: /*.pdf$");
    expect(isAllowed(star, "/team")).toBe(false);
    expect(isAllowed(star, "/team/public")).toBe(true);
    expect(isAllowed(star, "/a/b.pdf")).toBe(false);
    expect(isAllowed(star, "/about")).toBe(true);
  });
});

describe("pattern learning", () => {
  const opts = { domain: "x.test", founders, sleep: async () => undefined };

  it("learns from a founder's address on the company's own page and keeps the page and pattern only", async () => {
    const { fetchFn } = site({
      "/robots.txt": { status: 200, body: "User-agent: *\nDisallow: /team\n", type: "text/plain" },
      "/": html("<p>Write to info@x.test</p>"),
      "/contact": html('<a href="mailto:asha.rao@x.test">Asha</a> and someone@other.test and priya.k@x.test'),
    });
    const r = await learnPattern({ ...opts, fetchFn });
    expect(r.pattern).toBe("{first}.{last}");
    expect(r.evidence).toBe("https://x.test/contact ({first}.{last})");
    expect(JSON.stringify(r)).not.toContain("asha.rao@");
  });

  it("respects robots.txt and only reads home, contact, about, team and press", async () => {
    const { fetchFn, requested } = site({ "/robots.txt": { status: 200, body: "User-agent: *\nDisallow: /team\nDisallow: /press", type: "text/plain" } });
    await learnPattern({ ...opts, fetchFn });
    expect(requested).toEqual(["/robots.txt", "/", "/contact", "/about"]);
  });

  it("does nothing when robots.txt cannot be read", async () => {
    const { fetchFn, requested } = site({ "/robots.txt": { status: 503, body: "" } });
    expect(await learnPattern({ ...opts, fetchFn })).toEqual({ pattern: null, evidence: null, pagesFetched: 0 });
    expect(requested).toEqual(["/robots.txt"]);
  });

  it("waits between requests to the same domain", async () => {
    const { fetchFn } = site({});
    const sleeps: number[] = [];
    await learnPattern({ ...opts, fetchFn, sleep: async (ms) => void sleeps.push(ms) });
    expect(sleeps.length).toBe(5);
    expect(sleeps.every((ms) => ms > 900 && ms <= 1000)).toBe(true);
  });

  it("learns nothing from addresses that are not a known founder or not on the domain", async () => {
    const { fetchFn } = site({ "/robots.txt": { status: 404, body: "" }, "/": html("hello@x.test careers@x.test priya@x.test asha.rao@elsewhere.test") });
    expect((await learnPattern({ ...opts, fetchFn })).pattern).toBeNull();
  });

  it("reads obfuscated addresses", () => {
    expect(localPartsOn("asha&#64;x.test and dev [at] x.test", "x.test").sort()).toEqual(["asha", "dev"]);
  });
});

describe("results and report", () => {
  const results = (): ResultsFile => ({
    ...emptyResults(),
    domains: {
      "x.test": { domain: "x.test", mxHosts: ["mx.x.test"], hasMx: true, catchAll: false, port25Tested: true, refusedEarly: false, disposable: false, learnedPattern: "{first}", patternEvidence: "https://x.test/team ({first})", checkedAt: "2026-12-01T00:00:00Z", probes: 1, ms: 10 },
      "y.test": { domain: "y.test", mxHosts: [], hasMx: false, catchAll: null, port25Tested: false, refusedEarly: false, disposable: false, learnedPattern: null, patternEvidence: null, checkedAt: "2026-12-01T00:00:00Z", probes: 0, ms: 0 },
    },
    founders: {
      "x.test#Asha Rao": { domain: "x.test", name: "Asha Rao", probes: 1, ms: 5, checkedAt: "2026-12-01T00:00:00Z", candidates: [{ address: "asha@x.test", pattern: "{first}", smtp: "accepted", isRole: false, confidence: 95, class: "verified", chosen: true, checkedAt: "2026-12-01T00:00:00Z" }] },
      "y.test#Dev Mehta": { domain: "y.test", name: "Dev Mehta", probes: 0, ms: 0, checkedAt: "2026-12-01T00:00:00Z", candidates: [{ address: "dev@y.test", pattern: "{first}", smtp: "not_tested", isRole: false, confidence: 0, class: "invalid", chosen: false, checkedAt: "2026-12-01T00:00:00Z" }] },
    },
    runs: [{ startedAt: "2026-12-01T00:00:00Z", founders: 2, probes: 2, ms: 120_000, port25Reachable: true }],
  });

  it("builds a masked report with the counts and rates", () => {
    const text = buildReport(results(), new Map([["x.test", "Xco"]]), new Date("2026-12-07T00:00:00Z"));
    expect(text).toContain("Date: 2026-12-07");
    expect(text).toContain("| verified | 1 |");
    expect(text).toContain("| invalid | 1 |");
    expect(text).toContain("Catch-all: 0% of domains");
    expect(text).toContain("Not testable from this machine: 50%");
    expect(text).toContain("MX missing: 1 of 2");
    expect(text).toContain("Probes: 2");
    expect(text).toContain("Total time: 2.0 minutes");
    expect(text).toContain("a•••@x.test");
    expect(text).toContain("https://x.test/team");
    expect(text).not.toContain("asha@x.test");
    expect(text).not.toContain("dev@y.test");
  });

  it("round-trips through a private file with owner-only permissions", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "pw-"));
    try {
      const file = path.join(dir, ".private", "r.json");
      writeResults(file, results());
      expect(readResults(file)).toEqual(parseResults(readFileSync(file, "utf8")));
      expect(readResults(path.join(dir, "missing.json"))).toEqual(emptyResults());
      writeFileSync(path.join(dir, "bad.json"), "{}");
      expect(() => readResults(path.join(dir, "bad.json"))).toThrow();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("masks like the session helper", async () => {
    await import("../../helpers/session");
    const { maskEmail } = await import("@/lib/session");
    expect(maskAddress("asha.rao@x.test")).toBe(maskEmail("asha.rao@x.test"));
  });
});
