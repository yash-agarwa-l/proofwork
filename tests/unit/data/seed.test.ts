import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { seed, SeedError } from "@/db/seed";
import * as schema from "@/db/schema";
import { getChosenEmail } from "@/lib/emailfinder/service";
import { emptyResults } from "@/lib/emailfinder/results";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const S_HEAD = "name,domain,website,one_liner,description,sector,stage,city,remote_ok,team_size_band,founded_year,tech_tags,oss_dependencies,recent_signal,recent_signal_url,recent_signal_date,careers_url,github_org,why_i_want,source_urls";
const F_HEAD = "startup_domain,full_name,first_name,last_name,role,linkedin_url,x_handle,education,prior_companies,communities,bio,public_writing_url,source_urls";
const startupRow = (o: Record<string, string> = {}) => {
  const v = { name: "Acme", domain: "acme.test", website: "https://acme.test", one_liner: "Ships things", description: "", sector: "devtools", stage: "seed", city: "Pune", remote_ok: "true", team_size_band: "1-10", founded_year: "2024", tech_tags: "typescript|go", oss_dependencies: "", recent_signal: "", recent_signal_url: "", recent_signal_date: "2026-05-01", careers_url: "", github_org: "", why_i_want: "", source_urls: "https://src.test/acme", ...o };
  return Object.values(v).map((x) => (/[,"]/.test(x) ? `"${x}"` : x)).join(",");
};
const founderRow = (o: Record<string, string> = {}) => {
  const v = { startup_domain: "acme.test", full_name: "Asha Rao", first_name: "Asha", last_name: "Rao", role: "CEO", linkedin_url: "", x_handle: "", education: "TIET|Some College", prior_companies: "Razorpay", communities: "Google Summer of Code", bio: "", public_writing_url: "", source_urls: "https://src.test/asha", ...o };
  return Object.values(v).join(",");
};
const FACTS = "entity_type,entity_key,field,source_url\nstartup,acme.test,stage,https://src.test/stage\nfounder,acme.test#Asha Rao,education.0,https://src.test/edu\n";

function dir(files: { startups?: string[]; founders?: string[]; facts?: string }) {
  const d = mkdtempSync(path.join(os.tmpdir(), "pw-seed-"));
  dirs.push(d);
  if (files.startups) writeFileSync(path.join(d, "startups.csv"), [S_HEAD, ...files.startups].join("\n") + "\n");
  if (files.founders) writeFileSync(path.join(d, "founders.csv"), [F_HEAD, ...files.founders].join("\n") + "\n");
  if (files.facts !== undefined) writeFileSync(path.join(d, "fact_sources.csv"), files.facts);
  return d;
}
const good = () => dir({ startups: [startupRow()], founders: [founderRow()], facts: FACTS });
const counts = async () => ({
  startups: (await t.db.select().from(schema.startup)).length,
  founders: (await t.db.select().from(schema.founder)).length,
});

describe("seed", () => {
  it("loads, normalises and fills fact sources", async () => {
    const d = good();
    const c = await seed(t.db, { dir: d, results: null });
    expect(c).toMatchObject({ startups: 1, founders: 1, factSources: 2 });
    const [s] = await t.db.select().from(schema.startup);
    expect(s).toMatchObject({ domain: "acme.test", stage: "seed", sector: "devtools", remoteOk: true, foundedYear: 2024, techTags: ["TypeScript", "Go"] });
    expect(s!.factSources).toEqual({ stage: "https://src.test/stage" });
    expect(s!.lastVerifiedAt).toBeInstanceOf(Date);
    const [f] = await t.db.select().from(schema.founder);
    expect(f!.education[0]).toBe("Thapar Institute of Engineering & Technology");
    expect(f!.education[1]).toBe("Some College");
    expect(f!.priorCompanies).toEqual(["Razorpay"]);
    expect(f!.communities).toEqual(["GSoC"]);
    expect(f!.factSources).toEqual({ "education.0": "https://src.test/edu" });
  });

  it("is idempotent: a second run adds nothing and keeps the verified date", async () => {
    const d = good();
    await seed(t.db, { dir: d, results: null });
    const before = await counts();
    const [s1] = await t.db.select().from(schema.startup);
    await seed(t.db, { dir: d, results: null });
    expect(await counts()).toEqual(before);
    const [s2] = await t.db.select().from(schema.startup);
    expect(s2!.id).toBe(s1!.id);
    expect(s2!.lastVerifiedAt).toEqual(s1!.lastVerifiedAt);
  });

  it("updates a changed row in place", async () => {
    await seed(t.db, { dir: good(), results: null });
    await seed(t.db, { dir: dir({ startups: [startupRow({ city: "Delhi" })], founders: [founderRow({ role: "CTO" })], facts: FACTS }), results: null });
    expect((await t.db.select().from(schema.startup))[0]!.city).toBe("Delhi");
    expect((await t.db.select().from(schema.founder))[0]!.role).toBe("CTO");
  });

  const bad: [string, Parameters<typeof dir>[0], RegExp][] = [
    ["an empty source_urls on a startup", { startups: [startupRow({ source_urls: "" })], founders: [founderRow()], facts: FACTS }, /startups\.csv row 2 \(acme\.test\).*source_urls/],
    ["an empty source_urls on a founder", { startups: [startupRow()], founders: [founderRow({ source_urls: "" })], facts: FACTS }, /founders\.csv row 2 \(Asha Rao\).*source_urls/],
    ["a bad stage", { startups: [startupRow({ stage: "unicorn" })], founders: [founderRow()], facts: FACTS }, /startups\.csv row 2.*stage/],
    ["a bad sector", { startups: [startupRow({ sector: "crypto" })], founders: [founderRow()], facts: FACTS }, /startups\.csv row 2.*sector/],
    ["a duplicate domain", { startups: [startupRow(), startupRow({ name: "Acme 2" })], founders: [founderRow()], facts: FACTS }, /startups\.csv row 3.*duplicate domain/],
    ["an orphan founder", { startups: [startupRow()], founders: [founderRow(), founderRow({ startup_domain: "nowhere.test", full_name: "Lost One" })], facts: FACTS }, /founders\.csv row 3 \(Lost One\).*orphan/],
    ["a duplicate founder", { startups: [startupRow()], founders: [founderRow(), founderRow()], facts: FACTS }, /founders\.csv row 3.*duplicate founder/],
    ["an orphan fact source", { startups: [startupRow()], founders: [founderRow()], facts: FACTS + "startup,gone.test,stage,https://src.test/x\n" }, /fact_sources\.csv row 4.*orphan/],
    ["a bad fact source URL", { startups: [startupRow()], founders: [founderRow()], facts: FACTS + "startup,acme.test,city,not-a-url\n" }, /fact_sources\.csv row 4.*source_url/],
    ["a www domain", { startups: [startupRow({ domain: "www.acme.test" })], founders: [founderRow({ startup_domain: "www.acme.test" })], facts: "entity_type,entity_key,field,source_url\n" }, /startups\.csv row 2.*domain/],
    ["a bad date", { startups: [startupRow({ recent_signal_date: "May 2026" })], founders: [founderRow()], facts: FACTS }, /recent_signal_date/],
  ];
  it.each(bad)("fails loudly, with file and row, on %s, and writes nothing", async (_n, files, message) => {
    const before = await counts();
    await expect(seed(t.db, { dir: dir(files), results: null })).rejects.toThrow(SeedError);
    await expect(seed(t.db, { dir: dir(files), results: null })).rejects.toThrow(message);
    expect(await counts()).toEqual(before);
  });

  it("treats a missing file as an error", async () => {
    await expect(seed(t.db, { dir: dir({ startups: [startupRow()], founders: [founderRow()] }), results: null })).rejects.toThrow(/fact_sources\.csv: file is missing/);
    await expect(seed(t.db, { dir: dir({}), results: null })).rejects.toThrow(/startups\.csv: file is missing[\s\S]*founders\.csv: file is missing/);
  });

  it("reports every problem in one go", async () => {
    const err = await seed(t.db, { dir: dir({ startups: [startupRow({ stage: "x" }), startupRow({ domain: "b.test", sector: "y" })], founders: [founderRow()], facts: FACTS }), results: null }).catch((e) => e);
    expect(err).toBeInstanceOf(SeedError);
    expect(err.issues.length).toBeGreaterThanOrEqual(2);
  });
});

describe("seed with email results", () => {
  const resultsFile = (extra: object = {}) => {
    const d = mkdtempSync(path.join(os.tmpdir(), "pw-res-"));
    dirs.push(d);
    const file = path.join(d, "email-results.json");
    const now = "2026-12-01T00:00:00.000Z";
    writeFileSync(file, JSON.stringify({
      ...emptyResults(),
      domains: { "acme.test": { domain: "acme.test", mxHosts: ["mx.acme.test"], hasMx: true, catchAll: false, port25Tested: true, refusedEarly: false, disposable: false, learnedPattern: "{first}", patternEvidence: "https://acme.test/team ({first})", checkedAt: now, probes: 1, ms: 1 } },
      founders: {
        "acme.test#Asha Rao": { domain: "acme.test", name: "Asha Rao", probes: 1, ms: 1, checkedAt: now, candidates: [
          { address: "asha@acme.test", pattern: "{first}", smtp: "accepted", isRole: false, confidence: 95, class: "verified", chosen: true, checkedAt: now },
          { address: "asha.rao@acme.test", pattern: "{first}.{last}", smtp: "not_tested", isRole: false, confidence: 40, class: "guess", chosen: false, checkedAt: now },
        ] },
        "gone.test#Nobody": { domain: "gone.test", name: "Nobody", probes: 0, ms: 0, checkedAt: now, candidates: [] },
      },
      ...extra,
    }));
    return file;
  };

  it("loads domain profiles and candidates, skips unknown founders, and is idempotent", async () => {
    const file = resultsFile();
    const d = good();
    const c = await seed(t.db, { dir: d, results: file });
    expect(c.emailFounders).toBe(1);
    expect(c.emailSkipped).toEqual(["gone.test#Nobody"]);
    await seed(t.db, { dir: d, results: file });
    expect(await t.db.select().from(schema.emailCandidate)).toHaveLength(2);
    expect(await t.db.select().from(schema.domainProfile)).toHaveLength(1);
    const [f] = await t.db.select().from(schema.founder);
    expect(await getChosenEmail(f!.id)).toEqual({ address: "asha@acme.test", class: "verified", confidence: 95, catchAll: false });
  });

  it("reads the path in EMAIL_RESULTS_PATH, and fails if it points nowhere", async () => {
    const file = resultsFile();
    process.env.EMAIL_RESULTS_PATH = file;
    try {
      expect((await seed(t.db, { dir: good() })).emailFounders).toBe(1);
      process.env.EMAIL_RESULTS_PATH = path.join(path.dirname(file), "missing.json");
      await expect(seed(t.db, { dir: good() })).rejects.toThrow(/email results: file not found/);
    } finally { delete process.env.EMAIL_RESULTS_PATH; }
  });

  it("rejects a malformed results file before changing anything", async () => {
    const d = mkdtempSync(path.join(os.tmpdir(), "pw-res-"));
    dirs.push(d);
    const file = path.join(d, "r.json");
    writeFileSync(file, JSON.stringify({ version: 1, domains: {}, founders: { x: { nope: true } }, runs: [] }));
    const before = await counts();
    await expect(seed(t.db, { dir: good(), results: file })).rejects.toThrow();
    expect(await counts()).toEqual(before);
  });

  it("returns null for a founder with no chosen address", async () => {
    const [s] = await t.db.select().from(schema.startup);
    const [f] = await t.db.insert(schema.founder).values({ startupId: s!.id, fullName: "No Email", firstName: "No", sourceUrls: ["https://src.test/x"] }).returning();
    expect(await getChosenEmail(f!.id)).toBeNull();
  });
});
