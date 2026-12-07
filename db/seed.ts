import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { Sector, Stage } from "@/lib/contracts";
import { normalize } from "@/lib/facts";
import { parseResults, type ResultsFile } from "@/lib/emailfinder/results";
import type { Db } from "./client";
import * as schema from "./schema";

export const SEED_DIR = path.join(process.cwd(), "data", "seed");
const FILES = { startups: "startups.csv", founders: "founders.csv", facts: "fact_sources.csv" } as const;

/** Every problem found, each with its file and row, so one run shows all of them. */
export class SeedError extends Error {
  constructor(public issues: string[]) {
    super(`Seed data is not valid (${issues.length} problem${issues.length === 1 ? "" : "s"}):\n${issues.slice(0, 40).map((i) => `  - ${i}`).join("\n")}${issues.length > 40 ? `\n  ... and ${issues.length - 40} more` : ""}`);
    this.name = "SeedError";
  }
}

const blank = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === "" ? undefined : v), s.optional());
const list = z.preprocess((v) => (typeof v === "string" ? v.split("|").map((x) => x.trim()).filter(Boolean) : v), z.array(z.string()));
const httpUrl = z.url().refine((u) => /^https?:\/\//i.test(u), "must start with http:// or https://");
const sources = z.preprocess((v) => (typeof v === "string" ? v.split("|").map((x) => x.trim()).filter(Boolean) : v), z.array(httpUrl).min(1, "source_urls is empty"));
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD").refine((d) => !Number.isNaN(Date.parse(d)), "not a real date");
const bool = z.enum(["true", "false"]).transform((v) => v === "true");
const DOMAIN = /^(?!www\.)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

const StartupRow = z.object({
  name: z.string().min(1, "name is empty"),
  domain: z.string().regex(DOMAIN, "domain must be lowercase, without www., like example.com"),
  website: blank(httpUrl),
  one_liner: blank(z.string()),
  description: blank(z.string()),
  sector: blank(Sector),
  stage: blank(Stage),
  city: blank(z.string()),
  remote_ok: blank(bool),
  team_size_band: blank(z.string()),
  founded_year: blank(z.coerce.number().int().min(1990).max(2100)),
  tech_tags: list,
  oss_dependencies: list,
  recent_signal: blank(z.string()),
  recent_signal_url: blank(httpUrl),
  recent_signal_date: blank(isoDate),
  careers_url: blank(httpUrl),
  github_org: blank(z.string()),
  why_i_want: blank(z.string()),
  source_urls: sources,
});

const FounderRow = z.object({
  startup_domain: z.string().min(1, "startup_domain is empty"),
  full_name: z.string().min(1, "full_name is empty"),
  first_name: z.string().min(1, "first_name is empty"),
  last_name: blank(z.string()),
  role: blank(z.string()),
  linkedin_url: blank(httpUrl),
  x_handle: blank(z.string()),
  education: list,
  prior_companies: list,
  communities: list,
  bio: blank(z.string()),
  public_writing_url: blank(httpUrl),
  source_urls: sources,
});

const FactRow = z.object({
  entity_type: z.enum(["startup", "founder"]),
  entity_key: z.string().min(1, "entity_key is empty"),
  field: z.string().min(1, "field is empty"),
  source_url: httpUrl,
});

type StartupData = z.infer<typeof StartupRow>;
type FounderData = z.infer<typeof FounderRow>;

export interface SeedData {
  startups: StartupData[];
  founders: FounderData[];
  /** Keyed by `domain` or `domain#Full Name`, then by field. */
  facts: { startup: Map<string, Record<string, string>>; founder: Map<string, Record<string, string>> };
}

function readCsv<T extends z.ZodType>(dir: string, file: string, schema: T, issues: string[]): { row: number; data: z.infer<T> }[] {
  const full = path.join(dir, file);
  if (!existsSync(full)) { issues.push(`${file}: file is missing (${full})`); return []; }
  let records: Record<string, string>[];
  try {
    records = parse(readFileSync(full, "utf8"), { columns: true, skip_empty_lines: true, bom: true, trim: true });
  } catch (e) {
    issues.push(`${file}: cannot read CSV: ${e instanceof Error ? e.message : String(e)}`);
    return [];
  }
  const required = Object.keys((schema as unknown as z.ZodObject).shape);
  const header = new Set(Object.keys(records[0] ?? {}));
  const missing = records.length > 0 ? required.filter((c) => !header.has(c)) : [];
  if (missing.length > 0) { issues.push(`${file} row 1: header is missing ${missing.join(", ")}`); return []; }
  const out: { row: number; data: z.infer<T> }[] = [];
  records.forEach((r, i) => {
    const parsed = schema.safeParse(r);
    const row = i + 2; // line 1 is the header
    if (parsed.success) out.push({ row, data: parsed.data });
    else for (const iss of parsed.error.issues) issues.push(`${file} row ${row}${r.domain ? ` (${r.domain})` : r.full_name ? ` (${r.full_name})` : ""}: ${iss.path.join(".") || "row"}: ${iss.message}`);
  });
  return out;
}

/** Reads and checks the three files. Throws `SeedError` listing every problem. */
export function loadSeedData(dir = SEED_DIR): SeedData {
  const issues: string[] = [];
  const startups = readCsv(dir, FILES.startups, StartupRow, issues);
  const founders = readCsv(dir, FILES.founders, FounderRow, issues);
  const facts = readCsv(dir, FILES.facts, FactRow, issues);

  const domains = new Set<string>();
  for (const { row, data } of startups) {
    if (domains.has(data.domain)) issues.push(`${FILES.startups} row ${row} (${data.domain}): duplicate domain`);
    domains.add(data.domain);
  }
  const names = new Set<string>();
  for (const { row, data } of founders) {
    if (!domains.has(data.startup_domain)) issues.push(`${FILES.founders} row ${row} (${data.full_name}): orphan, no startup with domain ${data.startup_domain}`);
    const key = `${data.startup_domain}#${data.full_name}`;
    if (names.has(key)) issues.push(`${FILES.founders} row ${row} (${data.full_name}): duplicate founder for ${data.startup_domain}`);
    names.add(key);
  }
  const out: SeedData["facts"] = { startup: new Map(), founder: new Map() };
  for (const { row, data } of facts) {
    const known = data.entity_type === "startup" ? domains.has(data.entity_key) : names.has(data.entity_key);
    if (!known) { issues.push(`${FILES.facts} row ${row}: orphan, no ${data.entity_type} with key ${data.entity_key}`); continue; }
    const map = out[data.entity_type];
    const fields = map.get(data.entity_key) ?? {};
    if (fields[data.field] && fields[data.field] !== data.source_url) issues.push(`${FILES.facts} row ${row}: ${data.entity_key} ${data.field} has two different source URLs`);
    fields[data.field] = data.source_url;
    map.set(data.entity_key, fields);
  }
  if (issues.length > 0) throw new SeedError(issues);
  return { startups: startups.map((s) => s.data), founders: founders.map((f) => f.data), facts: out };
}

/** Lists keep their positions so that `education.0` still points at the right item. */
const each = (kind: Parameters<typeof normalize>[0], values: string[]) => values.map((v) => normalize(kind, v));

export interface SeedCounts { startups: number; founders: number; factSources: number; emailFounders: number; emailSkipped: string[] }

/** Loads the CSVs and, if present, the private email results. Safe to run again. */
export async function seed(db: Db, opts: { dir?: string; results?: string | null } = {}): Promise<SeedCounts> {
  const data = loadSeedData(opts.dir);
  const resultsPath = resolveResultsPath(opts.results);
  // Read before writing anything, so a bad results file changes nothing.
  const results = resultsPath ? parseResults(readFileSync(resultsPath, "utf8")) : null;
  const counts: SeedCounts = { startups: 0, founders: 0, factSources: 0, emailFounders: 0, emailSkipped: [] };

  await db.transaction(async (tx) => {
    for (const s of data.startups) {
      const factSources = data.facts.startup.get(s.domain) ?? {};
      const values = {
        name: s.name, domain: s.domain, website: s.website ?? null, oneLiner: s.one_liner ?? null, description: s.description ?? null,
        sector: s.sector ?? null, stage: s.stage ?? null, city: s.city ?? null, remoteOk: s.remote_ok ?? null, teamSizeBand: s.team_size_band ?? null,
        foundedYear: s.founded_year ?? null, techTags: each("skill", s.tech_tags), ossDependencies: s.oss_dependencies,
        recentSignal: s.recent_signal ?? null, recentSignalUrl: s.recent_signal_url ?? null, recentSignalDate: s.recent_signal_date ?? null,
        careersUrl: s.careers_url ?? null, githubOrg: s.github_org ?? null, whyIWant: s.why_i_want ?? null, sourceUrls: s.source_urls, factSources,
      };
      // lastVerifiedAt is set when a startup is first added and left alone afterwards, so the stale badge stays honest.
      await tx.insert(schema.startup).values({ ...values, lastVerifiedAt: new Date() }).onConflictDoUpdate({ target: schema.startup.domain, set: values });
      counts.startups++;
      counts.factSources += Object.keys(factSources).length;
    }
    const ids = new Map((await tx.select({ id: schema.startup.id, domain: schema.startup.domain }).from(schema.startup).where(inArray(schema.startup.domain, data.startups.map((s) => s.domain)))).map((r) => [r.domain, r.id]));
    for (const f of data.founders) {
      const factSources = data.facts.founder.get(`${f.startup_domain}#${f.full_name}`) ?? {};
      const values = {
        startupId: ids.get(f.startup_domain)!, fullName: f.full_name, firstName: f.first_name, lastName: f.last_name ?? null, role: f.role ?? null,
        linkedinUrl: f.linkedin_url ?? null, xHandle: f.x_handle ?? null, education: each("education", f.education),
        priorCompanies: each("company", f.prior_companies), communities: each("community", f.communities), bio: f.bio ?? null,
        publicWritingUrl: f.public_writing_url ?? null, sourceUrls: f.source_urls, factSources,
      };
      await tx.insert(schema.founder).values(values).onConflictDoUpdate({ target: [schema.founder.startupId, schema.founder.fullName], set: values });
      counts.founders++;
      counts.factSources += Object.keys(factSources).length;
    }
    if (results) {
      const r = await loadEmailResults(tx as unknown as Db, results);
      counts.emailFounders = r.loaded;
      counts.emailSkipped = r.skipped;
    }
  });
  return counts;
}

/** An explicit path must exist. Without one, the default private file is used if it is there. */
function resolveResultsPath(explicit: string | null | undefined): string | null {
  if (explicit === null) return null;
  const given = explicit ?? process.env.EMAIL_RESULTS_PATH;
  if (given) {
    if (!existsSync(given)) throw new SeedError([`email results: file not found at ${given}`]);
    return given;
  }
  const fallback = path.join(process.cwd(), ".private", "email-results.json");
  return existsSync(fallback) ? fallback : null;
}

/**
 * Stores probe results. A founder in the results who is not in the database is skipped and reported,
 * since the file can be older than the CSVs. Each founder's candidates are replaced, so a second run changes nothing.
 */
export async function loadEmailResults(db: Db, results: ResultsFile): Promise<{ loaded: number; skipped: string[] }> {
  const skipped: string[] = [];
  let loaded = 0;
  for (const d of Object.values(results.domains)) {
    const values = {
      mxHosts: d.mxHosts, hasMx: d.hasMx, catchAll: d.catchAll, port25Tested: d.port25Tested,
      learnedPattern: d.learnedPattern, patternEvidence: d.patternEvidence, checkedAt: new Date(d.checkedAt),
    };
    await db.insert(schema.domainProfile).values({ domain: d.domain, ...values }).onConflictDoUpdate({ target: schema.domainProfile.domain, set: values });
  }
  for (const f of Object.values(results.founders)) {
    const [row] = await db.select({ id: schema.founder.id }).from(schema.founder)
      .innerJoin(schema.startup, eq(schema.startup.id, schema.founder.startupId))
      .where(and(eq(schema.startup.domain, f.domain), eq(schema.founder.fullName, f.name))).limit(1);
    if (!row) { skipped.push(`${f.domain}#${f.name}`); continue; }
    await db.delete(schema.emailCandidate).where(eq(schema.emailCandidate.founderId, row.id));
    if (f.candidates.length > 0) {
      await db.insert(schema.emailCandidate).values(f.candidates.map((c) => ({
        founderId: row.id, address: c.address, pattern: c.pattern, smtp: c.smtp, isRole: c.isRole,
        confidence: c.confidence, class: c.class, chosen: c.chosen, checkedAt: new Date(c.checkedAt),
      })));
    }
    loaded++;
  }
  return { loaded, skipped };
}

async function main() {
  const { loadEnv } = await import("./env");
  loadEnv();
  const url = process.env.DATABASE_URL;
  let db: Db;
  let close: () => Promise<void>;
  if (url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const pool = new Pool({ connectionString: url, max: 1 });
    db = drizzle(pool, { schema }) as unknown as Db;
    close = () => pool.end();
  } else if (process.env.VERCEL) {
    throw new Error("DATABASE_URL is required in production.");
  } else {
    const { createPgliteDb } = await import("./client");
    const opened = await createPgliteDb(".pglite");
    db = opened.db;
    close = () => opened.close();
  }
  try {
    const c = await seed(db);
    console.log(`Seeded ${c.startups} startups, ${c.founders} founders, ${c.factSources} fact sources, email results for ${c.emailFounders} founders.`);
    if (c.emailSkipped.length > 0) console.warn(`Skipped ${c.emailSkipped.length} email result(s) with no matching founder.`);
  } finally {
    await close();
  }
}

// Run only when started as a script (`tsx db/seed.ts`), not when a test imports it.
if (/(^|[\\/])seed\.ts$/.test(process.argv[1] ?? "")) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
