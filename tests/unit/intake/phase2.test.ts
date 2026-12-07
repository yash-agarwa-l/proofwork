import { cookieJar } from "../../helpers/session";
import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { candidate, candidateFact, proofItem } from "@/db/schema";
import { POST as github } from "@/app/api/profile/github/route";
import { POST as draftStory, PUT as putStory } from "@/app/api/profile/story/route";
import { PUT as putVoice } from "@/app/api/profile/voice/route";
import { startSession } from "@/lib/session";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const send = (method: string, body?: unknown) => new Request("http://x/api", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

const repo = (name: string, o: object = {}) => ({ name, html_url: `https://github.com/dev/${name}`, description: `${name} tool`, fork: false, size: 10, stargazers_count: 1, pushed_at: "2026-01-01T00:00:00Z", language: "Kotlin", topics: ["docker", "nonsense"], owner: { login: "dev" }, ...o });
const pr = { title: "Faster commits", html_url: "https://github.com/apache/kafka/pull/1", closed_at: "2026-02-01T00:00:00Z", repository_url: "https://api.github.com/repos/apache/kafka" };
const mockGithub = (opts: { repos?: unknown; prs?: () => Response; status?: number } = {}) => {
  const calls: { url: string; auth: string | null }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, auth: new Headers(init?.headers).get("authorization") });
    if (url.includes("/search/issues")) return opts.prs?.() ?? Response.json({ items: [pr] });
    if (opts.status) return new Response("{}", { status: opts.status });
    return Response.json(opts.repos ?? [repo("alpha", { stargazers_count: 5 }), repo("fork", { fork: true }), repo("empty", { size: 0 }), repo("nodesc", { description: null })]);
  }));
  return calls;
};
const rows = (id: string) => t.db.select().from(proofItem).where(eq(proofItem.candidateId, id));

describe("GitHub import", () => {
  it("imports repos and merged PRs, then updates without duplicating or overwriting edits", async () => {
    vi.stubEnv("GITHUB_TOKEN", "tok");
    const calls = mockGithub();
    cookieJar.clear();
    const c = await startSession();
    const res = await github(send("POST", { username: "dev" }));
    expect(res.status).toBe(200);
    expect((await res.json()).created).toBe(2);
    expect(calls.every((x) => x.url.startsWith("https://api.github.com/") && x.auth === "Bearer tok")).toBe(true);
    const items = await rows(c.id);
    const repoItem = items.find((p) => p.kind === "repo")!;
    expect(repoItem).toMatchObject({ title: "alpha", verified: true });
    expect(repoItem.skills).toEqual(["Kotlin", "Docker"]);
    expect(items.find((p) => p.kind === "pr")).toMatchObject({ targetRepo: "apache/kafka", verified: true });
    await t.db.update(proofItem).set({ title: "My edit" }).where(eq(proofItem.id, repoItem.id));
    await github(send("POST", { username: "dev" }));
    const again = await rows(c.id);
    expect(again).toHaveLength(2);
    expect(again.find((p) => p.id === repoItem.id)?.title).toBe("My edit");
    expect((await t.db.select().from(candidate).where(eq(candidate.id, c.id)))[0]?.githubUsername).toBe("dev");
  });

  it("rejects bad usernames before any request", async () => {
    const calls = mockGithub();
    cookieJar.clear();
    await startSession();
    for (const u of ["../x", "a b", "-a", "a--b-", "x".repeat(40), "a/b?c"]) expect((await github(send("POST", { username: u }))).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("says unknown user and stores nothing", async () => {
    mockGithub({ status: 404 });
    cookieJar.clear();
    const c = await startSession();
    const res = await github(send("POST", { username: "nobody-here" }));
    expect(res.status).toBe(404);
    expect(await rows(c.id)).toHaveLength(0);
  });

  it("reports the reset time in IST and keeps partial results", async () => {
    const reset = String(Math.floor(Date.UTC(2026, 11, 7, 6, 30) / 1000)); // 12:00 IST
    mockGithub({ prs: () => new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset } }) });
    cookieJar.clear();
    const c = await startSession();
    const body = await (await github(send("POST", { username: "devtwo" }))).json();
    expect(body.created).toBe(1);
    expect(body.partial).toContain("12:00 IST");
    expect(await rows(c.id)).toHaveLength(1);
    mockGithub({ status: 403 });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset } })));
    const limited = await github(send("POST", { username: "devthree" }));
    expect(limited.status).toBe(429);
    expect((await limited.json()).error).toContain("12:00 IST");
  });
});

describe("story line and voice sample", () => {
  async function seed() {
    cookieJar.clear();
    const c = await startSession();
    await t.db.insert(candidateFact).values([
      { candidateId: c.id, kind: "education", value: "TIET", normalizedValue: "Thapar Institute of Engineering & Technology", source: "form", userConfirmed: true },
      { candidateId: c.id, kind: "skill", value: "Kotlin", normalizedValue: "Kotlin", source: "form", userConfirmed: true },
      { candidateId: c.id, kind: "company", value: "Razorpay", normalizedValue: "Razorpay", source: "cv", userConfirmed: false },
    ]);
    return c;
  }

  it("drafts from confirmed facts only, and the draft passes the grounding check", async () => {
    await seed();
    const d = await (await draftStory(send("POST"))).json();
    expect(d.text).toMatch(/Thapar/);
    expect(d.text).toMatch(/Kotlin/);
    expect(d.text).not.toMatch(/Razorpay/);
    expect((await putStory(send("PUT", { text: d.text }))).status).toBe(200);
  });

  it("refuses an edit with unsupported names or numbers and says which", async () => {
    const c = await seed();
    const res = await putStory(send("PUT", { text: "I studied at TIET and led a team of 50 at Google." }));
    expect(res.status).toBe(422);
    const { error } = await res.json();
    expect(error).toMatch(/Google/);
    expect(error).toMatch(/50/);
    expect((await t.db.select().from(candidate).where(eq(candidate.id, c.id)))[0]?.storyLine).toBeNull();
  });

  it("will not draft with no confirmed facts", async () => {
    cookieJar.clear();
    await startSession();
    expect((await draftStory(send("POST"))).status).toBe(400);
  });

  it("saves a voice sample with limits", async () => {
    cookieJar.clear();
    const c = await startSession();
    expect((await putVoice(send("PUT", { text: "x".repeat(1501) }))).status).toBe(400);
    expect((await putVoice(send("PUT", { text: "a\n\nb\n\nc\n\nd" }))).status).toBe(400);
    expect((await putVoice(send("PUT", { text: "Hey, quick one.\n\nThanks!" }))).status).toBe(200);
    expect((await t.db.select().from(candidate).where(eq(candidate.id, c.id)))[0]?.voiceSample).toContain("quick one");
  });
});
