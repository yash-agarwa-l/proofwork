/**
 * Finds and checks founder email addresses. Run it on your own machine: port 25 is blocked on most hosts.
 *
 *   pnpm email-finder -- --dry-run
 *   pnpm email-finder -- --limit 20 --max-probes 50
 *
 * It reads founders from data/seed/*.csv, writes the full results to .private/email-results.json (git-ignored),
 * and writes a masked report to reports/email-verification.md. Full addresses are never printed.
 * It only ever sends EHLO, MAIL FROM, RCPT TO and QUIT. It never sends a message.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { loadEnv } from "../../db/env";
import { loadSeedData } from "../../db/seed";
import { Finder, pendingFounders, PROBES_PER_FOUNDER, type Budget, type FounderInput } from "../../lib/emailfinder/finder";
import { learnPattern } from "../../lib/emailfinder/learn";
import { buildReport } from "../../lib/emailfinder/report";
import { DEFAULT_RESULTS_PATH, founderKey, readResults, writeResults, type RunSummary } from "../../lib/emailfinder/results";
import { isPortReachable, isSafeAddress } from "../../lib/emailfinder/smtp";

const REPORT_PATH = path.join("reports", "email-verification.md");
const PORT25_CHECK_HOST = "gmail-smtp-in.l.google.com";

async function main() {
  loadEnv();
  const { values } = parseArgs({
    options: {
      limit: { type: "string" }, "max-probes": { type: "string", default: "50" }, "dry-run": { type: "boolean", default: false },
      "no-learn": { type: "boolean", default: false }, results: { type: "string", default: process.env.EMAIL_RESULTS_PATH || DEFAULT_RESULTS_PATH },
    },
  });
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  const maxProbes = Number(values["max-probes"]);
  if ((limit !== undefined && !(Number.isInteger(limit) && limit > 0)) || !(Number.isInteger(maxProbes) && maxProbes >= 0)) throw new Error("--limit and --max-probes must be whole numbers (limit above 0).");
  const resultsFile = values.results as string;

  const mailFrom = (process.env.PROBE_MAIL_FROM ?? "").trim().replace(/^<(.*)>$/, "$1");
  if (mailFrom && !isSafeAddress(mailFrom)) throw new Error("PROBE_MAIL_FROM is not a plain address.");

  const seed = loadSeedData();
  const startups = new Map(seed.startups.map((s) => [s.domain, s]));
  const all: FounderInput[] = seed.founders.map((f) => ({
    domain: f.startup_domain, name: f.full_name, first: f.first_name, last: f.last_name ?? null,
    website: startups.get(f.startup_domain)?.website ?? null, startup: startups.get(f.startup_domain)?.name ?? f.startup_domain,
  }));
  const results = readResults(resultsFile);
  const todo = pendingFounders(all, results.founders, limit);
  const domains = new Set(todo.map((f) => f.domain));
  console.log(`${all.length} founders in the seed files, ${Object.keys(results.founders).length} already done, ${todo.length} to run across ${domains.size} domains.`);

  if (values["dry-run"]) {
    const perDomain = domains.size - [...domains].filter((d) => results.domains[d]).length;
    console.log(`Dry run: no network, no files written. At most ${Math.min(maxProbes, perDomain + todo.length * PROBES_PER_FOUNDER)} probes, one connection at a time, 2 s apart.`);
    return;
  }
  if (todo.length === 0) { console.log("Nothing to do."); }

  const started = Date.now();
  const port25 = maxProbes > 0 && todo.length > 0 ? await isPortReachable(PORT25_CHECK_HOST, 25) : false;
  console.log(port25 ? "Port 25 is reachable." : "Port 25 is not reachable (or no probes allowed). Results will be marked not tested.");
  const finder = new Finder({ port25, mailFrom, helo: process.env.PROBE_HELO || undefined });
  const budget: Budget = { remaining: maxProbes, used: 0 };
  const run: RunSummary = { startedAt: new Date(started).toISOString(), founders: 0, probes: 0, ms: 0, port25Reachable: port25 };
  let stopping = false;
  process.on("SIGINT", () => { stopping = true; console.log("Stopping after this founder. Run again to resume."); });

  const save = () => {
    run.probes = budget.used;
    run.ms = Date.now() - started;
    writeResults(resultsFile, { ...results, runs: [...results.runs.filter((r) => r.startedAt !== run.startedAt), run] });
  };

  let n = 0;
  for (const f of todo) {
    if (stopping) break;
    n++;
    let domain = results.domains[f.domain];
    const fresh = !domain || Boolean(port25 && !domain.port25Tested && domain.hasMx);
    // A founder needs the catch-all test (if new) and up to four probes. Stop before starting one that cannot finish.
    if (port25 && (fresh || domain?.catchAll === false) && budget.remaining < (fresh ? 1 : 0) + PROBES_PER_FOUNDER) {
      console.log("Probe budget used up. Run again to resume.");
      break;
    }
    if (!domain || fresh) {
      const siblings = todo.filter((x) => x.domain === f.domain).map((x) => ({ first: x.first, last: x.last }));
      const learned = values["no-learn"] ? { pattern: null, evidence: null } : await learnPattern({ domain: f.domain, website: f.website, founders: siblings });
      domain = await finder.profileDomain(f.domain, { pattern: learned.pattern, evidence: learned.evidence }, budget);
      results.domains[f.domain] = domain;
    }
    const r = await finder.findFounder(f.name, { first: f.first, last: f.last }, domain, budget);
    results.founders[founderKey(f.domain, f.name)] = r;
    run.founders++;
    save();
    const best = r.candidates.find((c) => c.chosen);
    console.log(`[${n}/${todo.length}] ${f.name} at ${f.startup}: ${best ? `${best.class} (${best.confidence})` : "no usable address"}, ${r.probes} probes`);
  }

  save();
  mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, buildReport(readResults(resultsFile), new Map(seed.startups.map((s) => [s.domain, s.name]))));
  console.log(`Done in ${((Date.now() - started) / 1000).toFixed(0)} s with ${budget.used} probes. Report: ${REPORT_PATH}. Full results: ${resultsFile}`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
