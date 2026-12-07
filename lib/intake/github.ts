import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { dictionary, key } from "@/lib/facts";
import { getEnv } from "@/lib/env";
import { HttpError } from "@/lib/http";

const API = "https://api.github.com";
const DAY_MS = 24 * 60 * 60 * 1000;

export const USERNAME = /^[A-Za-z\d](?:[A-Za-z\d]|-(?=[A-Za-z\d])){0,38}$/;

class GithubLimit extends Error {
  constructor(public resetAt: Date | null) { super("rate limit"); }
}
class GithubMissing extends Error {}

/** "HH:MM IST" for a reset time. */
export const istTime = (d: Date) => `${d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false })} IST`;

/** GET from api.github.com only, cached in the database for 24 hours. Errors are never cached. */
async function ghGet<T>(path: string): Promise<T> {
  const db = await getDb();
  const cacheKey = `github:${path}`;
  const [hit] = await db.select().from(schema.apiCache).where(eq(schema.apiCache.key, cacheKey)).limit(1);
  if (hit && Date.now() - hit.fetchedAt.getTime() < DAY_MS) return hit.body as T;
  const token = getEnv().GITHUB_TOKEN;
  const res = await fetch(`${API}${path}`, {
    headers: { accept: "application/vnd.github+json", "user-agent": "proofwork", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) throw new GithubMissing();
  if ((res.status === 403 || res.status === 429) ) {
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    if (res.headers.get("x-ratelimit-remaining") === "0" || res.status === 429) throw new GithubLimit(reset ? new Date(reset * 1000) : null);
  }
  if (!res.ok) throw new HttpError(502, "GitHub did not answer. Try again later.", "github_error");
  const body = await res.json();
  await db.insert(schema.apiCache).values({ key: cacheKey, body }).onConflictDoUpdate({ target: schema.apiCache.key, set: { body, fetchedAt: new Date() } });
  return body as T;
}

type Repo = { name: string; html_url: string; description: string | null; fork: boolean; size: number; stargazers_count: number; pushed_at: string | null; language: string | null; topics?: string[]; owner: { login: string } };
type PrItem = { title: string; html_url: string; closed_at: string | null; repository_url: string };

const skillsFrom = (names: (string | null | undefined)[]) => {
  const dict = dictionary("skill");
  return [...new Set(names.flatMap((n) => { const c = n ? dict.get(key(n)) : undefined; return c ? [c] : []; }))].slice(0, 12);
};

export type ImportItem = { kind: "repo" | "pr"; title: string; url: string; summary: string; skills: string[]; targetRepo?: string };

export function pickRepos(repos: Repo[]): ImportItem[] {
  return repos
    .filter((r) => !r.fork && r.size > 0 && r.description?.trim() && r.html_url.startsWith("https://github.com/"))
    .sort((a, b) => b.stargazers_count - a.stargazers_count || (b.pushed_at ?? "").localeCompare(a.pushed_at ?? ""))
    .slice(0, 10)
    .map((r) => ({ kind: "repo", title: r.name.slice(0, 140), url: r.html_url, summary: r.description!.trim().slice(0, 280), skills: skillsFrom([r.language, ...(r.topics ?? [])]) }));
}

export function pickPrs(items: PrItem[]): ImportItem[] {
  const perRepo = new Map<string, number>();
  return items
    .filter((p) => p.html_url.startsWith("https://github.com/") && p.repository_url.includes("/repos/"))
    .sort((a, b) => (b.closed_at ?? "").localeCompare(a.closed_at ?? ""))
    .filter((p) => { const r = p.repository_url; const n = (perRepo.get(r) ?? 0) + 1; perRepo.set(r, n); return n <= 3; })
    .slice(0, 20)
    .map((p) => {
      const repo = p.repository_url.split("/repos/")[1]!;
      return { kind: "pr", title: p.title.trim().slice(0, 140) || "Merged pull request", url: p.html_url, summary: `Merged pull request in ${repo}`, skills: [], targetRepo: repo };
    });
}

export async function importGithub(candidateId: string, rawUsername: string) {
  const username = rawUsername.trim();
  if (!USERNAME.test(username)) throw new HttpError(400, "That is not a valid GitHub username.", "invalid_username");
  const u = encodeURIComponent(username);
  let partial: string | null = null;
  let repos: ImportItem[] = [];
  let prs: ImportItem[] = [];
  const limitMessage = (e: GithubLimit) => `GitHub limit reached, try after ${e.resetAt ? istTime(e.resetAt) : "a while"}.`;
  try {
    repos = pickRepos(await ghGet<Repo[]>(`/users/${u}/repos?type=owner&sort=pushed&per_page=100`));
  } catch (e) {
    if (e instanceof GithubMissing) throw new HttpError(404, "GitHub user not found.", "github_not_found");
    if (e instanceof GithubLimit) throw new HttpError(429, limitMessage(e), "github_rate_limited");
    throw e;
  }
  try {
    const q = encodeURIComponent(`is:pr is:merged author:${username} -user:${username}`);
    prs = pickPrs((await ghGet<{ items: PrItem[] }>(`/search/issues?q=${q}&sort=updated&per_page=100`)).items ?? []);
  } catch (e) {
    if (e instanceof GithubLimit) partial = `${limitMessage(e)} Your repositories were imported, merged pull requests were not.`;
    else if (!(e instanceof GithubMissing)) partial = "Merged pull requests could not be loaded. Your repositories were imported.";
  }

  const db = await getDb();
  const { proofItem } = schema;
  let created = 0;
  let updated = 0;
  await db.transaction(async (tx) => {
    const existing = await tx.select().from(proofItem).where(eq(proofItem.candidateId, candidateId));
    const byUrl = new Map(existing.map((p) => [p.url, p]));
    for (const it of [...repos, ...prs]) {
      const have = byUrl.get(it.url);
      if (have) {
        // The visitor may have edited the text, so only the check mark and empty skills are touched.
        await tx.update(proofItem).set({ verified: true, ...(have.skills.length === 0 && it.skills.length > 0 ? { skills: it.skills } : {}) })
          .where(and(eq(proofItem.id, have.id), eq(proofItem.candidateId, candidateId)));
        updated++;
      } else {
        await tx.insert(proofItem).values({ candidateId, kind: it.kind, title: it.title, url: it.url, summary: it.summary, skills: it.skills, targetRepo: it.targetRepo ?? null, verified: true });
        created++;
      }
    }
    await tx.update(schema.candidate).set({ githubUsername: username }).where(eq(schema.candidate.id, candidateId));
  });
  return { created, updated, partial };
}
