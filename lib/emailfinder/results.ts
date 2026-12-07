/** The private results file. It holds full addresses, so it lives in `.private/` (git-ignored) and nowhere else. */
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { EmailClass, SmtpResult } from "@/lib/contracts";

export const DEFAULT_RESULTS_PATH = path.join(".private", "email-results.json");

export const CandidateResult = z.object({
  address: z.string(),
  pattern: z.string(),
  smtp: SmtpResult,
  isRole: z.boolean(),
  confidence: z.number().int().min(0).max(100),
  class: EmailClass,
  chosen: z.boolean(),
  checkedAt: z.string(),
  /** SMTP reply code and short reason, never an address. */
  detail: z.string().optional(),
  ms: z.number().optional(),
});
export type CandidateResult = z.infer<typeof CandidateResult>;

export const DomainResult = z.object({
  domain: z.string(),
  mxHosts: z.array(z.string()),
  hasMx: z.boolean().nullable(),
  catchAll: z.boolean().nullable(),
  port25Tested: z.boolean(),
  /** The server refused at the banner, EHLO or MAIL FROM, so every probe there is unknown. */
  refusedEarly: z.boolean().default(false),
  disposable: z.boolean().default(false),
  learnedPattern: z.string().nullable(),
  patternEvidence: z.string().nullable(),
  checkedAt: z.string(),
  probes: z.number().int().default(0),
  ms: z.number().default(0),
});
export type DomainResult = z.infer<typeof DomainResult>;

export const FounderResult = z.object({
  domain: z.string(),
  name: z.string(),
  candidates: z.array(CandidateResult),
  probes: z.number().int(),
  ms: z.number(),
  checkedAt: z.string(),
});
export type FounderResult = z.infer<typeof FounderResult>;

export const RunSummary = z.object({
  startedAt: z.string(),
  founders: z.number().int(),
  probes: z.number().int(),
  ms: z.number(),
  port25Reachable: z.boolean(),
});
export type RunSummary = z.infer<typeof RunSummary>;

export const ResultsFile = z.object({
  version: z.literal(1),
  domains: z.record(z.string(), DomainResult),
  founders: z.record(z.string(), FounderResult),
  runs: z.array(RunSummary),
});
export type ResultsFile = z.infer<typeof ResultsFile>;

export const emptyResults = (): ResultsFile => ({ version: 1, domains: {}, founders: {}, runs: [] });
export const founderKey = (domain: string, name: string) => `${domain}#${name}`;

export function parseResults(text: string): ResultsFile {
  return ResultsFile.parse(JSON.parse(text));
}

export function readResults(file: string): ResultsFile {
  return existsSync(file) ? parseResults(readFileSync(file, "utf8")) : emptyResults();
}

/** Writes through a temporary file so an interrupted run never leaves half a file. Owner-only permissions. */
export function writeResults(file: string, data: ResultsFile) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(tmp, file);
}

/** Same format as `maskEmail` in the session module, without its server-only imports. */
export function maskAddress(address: string): string {
  const [local = "", domain = ""] = address.split("@");
  return `${local.slice(0, 1)}•••@${domain}`;
}

/** Highest confidence wins, and the earlier candidate on a tie. Invalid addresses are never chosen. */
export function chooseBest<T extends { confidence: number; class: string }>(rows: T[]): T | null {
  let best: T | null = null;
  for (const r of rows) if (r.class !== "invalid" && r.confidence > 0 && (!best || r.confidence > best.confidence)) best = r;
  return best;
}
