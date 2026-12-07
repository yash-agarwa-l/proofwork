/** The masked verification report. Takes the private results and returns text with no full address in it. */
import type { EmailClass } from "@/lib/contracts";
import { describeEvidence } from "./scoring";
import { maskAddress, type ResultsFile } from "./results";

const CLASSES: EmailClass[] = ["verified", "risky", "guess", "invalid"];
const pct = (n: number, d: number) => (d === 0 ? "0%" : `${Math.round((n / d) * 100)}%`);
const cell = (s: string) => s.replace(/\|/g, "/").replace(/\s+/g, " ");

export function buildReport(results: ResultsFile, startups: Map<string, string>, now = new Date()): string {
  const founders = Object.values(results.founders);
  const domains = Object.values(results.domains);
  const counts: Record<EmailClass | "none", number> = { verified: 0, risky: 0, guess: 0, invalid: 0, none: 0 };
  const rows: string[] = [];
  for (const f of founders) {
    const d = results.domains[f.domain];
    const best = f.candidates.find((c) => c.chosen) ?? [...f.candidates].sort((a, b) => b.confidence - a.confidence)[0];
    if (!best) { counts.none++; rows.push(`| ${cell(f.name)} | ${cell(startups.get(f.domain) ?? f.domain)} | none | none | no candidates |`); continue; }
    counts[best.class]++;
    const evidence = d
      ? describeEvidence({
          hasMx: d.hasMx, smtp: best.smtp, catchAll: d.catchAll, domainTested: d.port25Tested,
          matchesLearned: best.pattern === d.learnedPattern, prior: 0, disposable: d.disposable, pattern: best.pattern,
          learnedPattern: d.learnedPattern, patternEvidence: d.patternEvidence,
        })
      : "no domain data";
    rows.push(`| ${cell(f.name)} | ${cell(startups.get(f.domain) ?? f.domain)} | ${maskAddress(best.address)} | ${best.class} | ${cell(evidence)} |`);
  }
  const tested = domains.filter((d) => d.port25Tested);
  const total = domains.length;
  const runs = results.runs;
  const ms = runs.reduce((s, r) => s + r.ms, 0);
  const probes = runs.reduce((s, r) => s + r.probes, 0);
  const lines = [
    "# Email verification report",
    "",
    "Addresses are masked. Full results stay in the private results file.",
    "",
    `- Date: ${now.toISOString().slice(0, 10)}`,
    `- Founders run: ${founders.length}`,
    `- Domains: ${total}`,
    `- Probes: ${probes}`,
    `- Total time: ${(ms / 60_000).toFixed(1)} minutes`,
    "",
    "## Counts per class",
    "",
    "| Class | Founders |",
    "|---|---|",
    ...CLASSES.map((c) => `| ${c} | ${counts[c]} |`),
    ...(counts.none ? [`| no candidates | ${counts.none} |`] : []),
    "",
    "## Domains",
    "",
    `- Catch-all: ${pct(tested.filter((d) => d.catchAll === true).length, total)} of domains`,
    `- Inconclusive catch-all test: ${pct(tested.filter((d) => d.catchAll === null).length, total)}`,
    `- Not testable from this machine: ${pct(domains.filter((d) => !d.port25Tested).length, total)}`,
    `- MX missing: ${domains.filter((d) => d.hasMx === false).length} of ${total}`,
    "",
    "## Founders",
    "",
    "| Name | Startup | Address | Class | Evidence |",
    "|---|---|---|---|---|",
    ...rows,
    "",
  ];
  return lines.join("\n");
}
