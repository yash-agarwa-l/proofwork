/**
 * Pattern learning. Reads only the company's own home, contact, about, team and press pages, obeys robots.txt,
 * and waits one second between requests to a domain. It keeps the page URL and the pattern. It never keeps an address.
 * Commit emails from code hosting sites are not used at all.
 */
import { patternOf, PATTERNS, type NameParts, type Pattern } from "./patterns";
import { isAllowed, parseRobots, ROBOT_NAME, type RobotsRules } from "./robots";

export const LEARN_PATHS = ["/", "/contact", "/about", "/team", "/press"] as const;
const MAX_BYTES = 1_000_000;

export interface LearnResult {
  pattern: Pattern | null;
  /** The page and the pattern seen on it, such as `https://example.com/team ({first}.{last})`. */
  evidence: string | null;
  pagesFetched: number;
}

export interface LearnOptions {
  domain: string;
  /** Defaults to https://<domain>. Only its host is used, so a path is ignored. */
  website?: string | null;
  founders: NameParts[];
  fetchFn?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  gapMs?: number;
  userAgent?: string;
}

const EMAIL = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9][a-z0-9.-]{0,251}\.[a-z]{2,}/gi;

/** Addresses written in the page for this domain, as local parts only. */
export function localPartsOn(html: string, domain: string): string[] {
  const text = html.replace(/&#0*64;|&commat;|%40|\s*\[at\]\s*|\s*\(at\)\s*/gi, "@").replace(/&#0*46;/g, ".");
  const out = new Set<string>();
  for (const m of text.matchAll(EMAIL)) {
    const [local, host] = m[0].toLowerCase().split("@");
    if (local && host === domain) out.add(local);
  }
  return [...out];
}

export async function learnPattern(o: LearnOptions): Promise<LearnResult> {
  const fetchFn = o.fetchFn ?? fetch;
  const sleep = o.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const gap = o.gapMs ?? 1000;
  const ua = o.userAgent ?? `${ROBOT_NAME}/0.1`;
  let origin = `https://${o.domain}`;
  try { if (o.website) origin = `https://${new URL(o.website).host}`; } catch { /* keep the domain */ }
  const host = new URL(origin).hostname.replace(/^www\./, "");

  let lastRequest = 0;
  let pagesFetched = 0;
  const get = async (url: string): Promise<{ status: number; body: string; type: string } | null> => {
    const wait = lastRequest + gap - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    try {
      const res = await fetchFn(url, { headers: { "user-agent": ua, accept: "text/html,text/plain" }, redirect: "follow", signal: AbortSignal.timeout(10_000) });
      // A redirect to another site is not the company's own page.
      if (res.url && new URL(res.url).hostname.replace(/^www\./, "") !== host) return null;
      const body = (await res.text()).slice(0, MAX_BYTES);
      return { status: res.status, body, type: res.headers.get("content-type") ?? "" };
    } catch {
      return null;
    }
  };

  // 4xx: no rules. Unreachable or 5xx: treat everything as disallowed.
  const robotsRes = await get(`${origin}/robots.txt`);
  let rules: RobotsRules;
  if (robotsRes && robotsRes.status < 400) rules = parseRobots(robotsRes.body);
  else if (robotsRes && robotsRes.status < 500) rules = { allow: [], disallow: [] };
  else return { pattern: null, evidence: null, pagesFetched };

  const votes = new Map<Pattern, { n: number; url: string }>();
  for (const path of LEARN_PATHS) {
    if (!isAllowed(rules, path)) continue;
    const url = `${origin}${path}`;
    const page = await get(url);
    if (!page || page.status >= 400 || !/html|text/i.test(page.type || "text/html")) continue;
    pagesFetched++;
    for (const local of localPartsOn(page.body, o.domain)) {
      for (const f of o.founders) {
        const p = patternOf(local, f);
        if (p) votes.set(p, { n: (votes.get(p)?.n ?? 0) + 1, url: votes.get(p)?.url ?? url });
      }
    }
  }
  const best = [...votes.entries()].sort((a, b) => b[1].n - a[1].n || PATTERNS.indexOf(a[0]) - PATTERNS.indexOf(b[0]))[0];
  return best ? { pattern: best[0], evidence: `${best[1].url} (${best[0]})`, pagesFetched } : { pattern: null, evidence: null, pagesFetched };
}
