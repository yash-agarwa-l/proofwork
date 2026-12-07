/** The per-domain and per-founder steps of the run, kept apart from the command line so tests can drive them. */
import type { SmtpResult } from "@/lib/contracts";
import { generateCandidates, type NameParts } from "./patterns";
import { chooseBest, type CandidateResult, type DomainResult, type FounderResult } from "./results";
import { isDisposableDomain, isRoleAddress } from "./roles";
import { scoreCandidate } from "./scoring";
import { detectCatchAll, probeRcpt, probeWithRetry, type ProbeOptions } from "./smtp";
import { lookupMx, type MxResult } from "./mx";

export interface Deps {
  lookup?: (domain: string) => Promise<MxResult>;
  /** A single attempt. Retrying is added around it. */
  probe?: typeof probeRcpt;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  retryDelayMs?: number;
  /** Time between probes on one host. */
  hostGapMs?: number;
}

export interface Budget { remaining: number; used: number }

export interface FinderConfig {
  port25: boolean;
  mailFrom: string;
  helo?: string;
  port?: number;
  timeoutMs?: number;
}

/** One probe at a time per host, with a gap between them. Runs are serial, so this also keeps one connection per host. */
export class HostPacer {
  private last = new Map<string, number>();
  constructor(private gapMs: number, private sleep: (ms: number) => Promise<void>, private now: () => number) {}
  async wait(host: string) {
    const wait = (this.last.get(host) ?? 0) + this.gapMs - this.now();
    if (wait > 0) await this.sleep(wait);
    this.last.set(host, this.now());
  }
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const PROBES_PER_FOUNDER = 4;

export class Finder {
  private pacer: HostPacer;
  private sleep: (ms: number) => Promise<void>;
  private now: () => number;

  constructor(private cfg: FinderConfig, private deps: Deps = {}) {
    this.sleep = deps.sleep ?? defaultSleep;
    this.now = deps.now ?? Date.now;
    this.pacer = new HostPacer(deps.hostGapMs ?? 2000, this.sleep, this.now);
  }

  private async probe(host: string, address: string, budget: Budget) {
    await this.pacer.wait(host);
    budget.remaining--;
    budget.used++;
    const o: ProbeOptions = { host, address, mailFrom: this.cfg.mailFrom, helo: this.cfg.helo, port: this.cfg.port, timeoutMs: this.cfg.timeoutMs };
    return probeWithRetry(o, { retryDelayMs: this.deps.retryDelayMs, sleep: this.sleep, probe: this.deps.probe });
  }

  /** MX lookup, then the catch-all test if port 25 works. The learned pattern is passed in by the caller. */
  async profileDomain(domain: string, learned: { pattern: string | null; evidence: string | null }, budget: Budget): Promise<DomainResult> {
    const started = this.now();
    const mx = await (this.deps.lookup ?? lookupMx)(domain);
    const result: DomainResult = {
      domain, mxHosts: mx.hosts, hasMx: mx.hasMx, catchAll: null, port25Tested: false, refusedEarly: false,
      disposable: isDisposableDomain(domain), learnedPattern: learned.pattern, patternEvidence: learned.evidence,
      checkedAt: new Date(this.now()).toISOString(), probes: 0, ms: 0,
    };
    const host = mx.hosts[0];
    if (this.cfg.port25 && mx.hasMx && host && !result.disposable && budget.remaining > 0) {
      result.port25Tested = true;
      const before = budget.used;
      await this.pacer.wait(host);
      budget.remaining--;
      budget.used++;
      const { catchAll, outcome } = await detectCatchAll(host, domain, {
        mailFrom: this.cfg.mailFrom, helo: this.cfg.helo, port: this.cfg.port, timeoutMs: this.cfg.timeoutMs,
        retryDelayMs: this.deps.retryDelayMs, sleep: this.sleep,
        probe: this.deps.probe,
      });
      result.catchAll = catchAll;
      result.refusedEarly = outcome.refusedEarly;
      result.probes = budget.used - before;
    }
    result.ms = this.now() - started;
    return result;
  }

  /** Candidates for one founder, probed only when the domain is confirmed not catch-all. */
  async findFounder(name: string, parts: NameParts, d: DomainResult, budget: Budget): Promise<FounderResult> {
    const started = this.now();
    const candidates: CandidateResult[] = [];
    const host = d.mxHosts[0];
    const canProbe = this.cfg.port25 && d.port25Tested && d.catchAll === false && !d.refusedEarly && Boolean(host);
    let accepted = false;
    let probes = 0;
    for (const c of generateCandidates(parts, d.domain, d.learnedPattern)) {
      let smtp: SmtpResult = "not_tested";
      let detail: string | undefined;
      let ms: number | undefined;
      if (canProbe && !accepted && !d.refusedEarly && budget.remaining > 0 && host) {
        const out = await this.probe(host, c.address, budget);
        probes++;
        smtp = out.result;
        detail = `${out.code ?? "no reply"}${out.enhanced ? ` ${out.enhanced}` : ""}: ${out.reason}`;
        ms = out.ms;
        if (out.result === "accepted") accepted = true;
        if (out.refusedEarly) d.refusedEarly = true;
      }
      const { confidence, class: cls } = scoreCandidate({
        hasMx: d.hasMx, smtp, catchAll: d.catchAll, domainTested: d.port25Tested, matchesLearned: c.pattern === d.learnedPattern,
        prior: c.prior, disposable: d.disposable,
      });
      candidates.push({ address: c.address, pattern: c.pattern, smtp, isRole: isRoleAddress(c.address), confidence, class: cls, chosen: false, checkedAt: new Date(this.now()).toISOString(), detail, ms });
    }
    const best = chooseBest(candidates);
    if (best) best.chosen = true;
    return { domain: d.domain, name, candidates, probes, ms: this.now() - started, checkedAt: new Date(this.now()).toISOString() };
  }
}

export interface FounderInput { domain: string; name: string; first: string; last: string | null; website: string | null; startup: string }

/** Founders not yet in the results file, in file order, grouped so one domain is handled together. */
export function pendingFounders(all: FounderInput[], done: Record<string, unknown>, limit?: number): FounderInput[] {
  const todo = all.filter((f) => !(`${f.domain}#${f.name}` in done));
  const limited = limit === undefined ? todo : todo.slice(0, limit);
  const order = [...new Set(limited.map((f) => f.domain))];
  return order.flatMap((d) => limited.filter((f) => f.domain === d));
}
