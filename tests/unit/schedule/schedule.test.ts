import { cookieJar } from "../../helpers/session";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appState, domainProfile, outreach, startup, suppression } from "@/db/schema";
import { DELETE, POST } from "@/app/api/outreach/[id]/schedule/route";
import { POST as tickApi } from "@/app/api/cron/tick/route";
import { composeDraft, saveDraft } from "@/lib/compose/service";
import { candidateFactId, founderFactId, startupFactId } from "@/lib/facts";
import { setTransportForTests } from "@/lib/mail/send";
import { runTick } from "@/lib/schedule/tick";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

vi.mock("@/lib/emailfinder/service", () => ({ getChosenEmail: vi.fn() }));
vi.mock("@/lib/matching/service", () => ({ getMatch: vi.fn() }));
import { getChosenEmail } from "@/lib/emailfinder/service";
import { getMatch } from "@/lib/matching/service";

const t = setupTestDb();
const ADDRESS = "asha@ledgerly.example";
const sendMail = vi.fn(async (...args: unknown[]) => { void args; return {}; });
let n = 0;

async function setup() {
  const token = `sched-${++n}`;
  await t.db.delete(startup);
  await t.db.delete(suppression);
  const d = await seedBasic(t.db, createHash("sha256").update(token).digest("hex"));
  vi.mocked(getMatch).mockResolvedValue({
    founderId: d.founder.id, startupId: d.startup.id, score: 80, rank: 1,
    reasons: [
      { signal: "alumni", weight: 0.2, value: 1, text: "Same college", factIds: [candidateFactId(d.facts[0]!.id), founderFactId(d.founder.id, "education", 0)] },
      { signal: "stack", weight: 0.25, value: 1, text: "Kotlin", factIds: [candidateFactId(d.facts[1]!.id), startupFactId(d.startup.id, "tech_tags", 0)] },
    ],
  } as never);
  await t.db.insert(domainProfile).values({ domain: "ledgerly.example", catchAll: false }).onConflictDoNothing();
  vi.mocked(getChosenEmail).mockResolvedValue({ address: ADDRESS, class: "verified", confidence: 90, catchAll: false });
  cookieJar.clear();
  (await cookies()).set("pw_visitor", token, {});
  const draft = await composeDraft(d.candidate, d.founder.id, "advice");
  return { ...d, draft };
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const schedule = (id: string, body: unknown = {}) => POST(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), ctx(id));
const row = async (id: string) => (await t.db.select().from(outreach).where(eq(outreach.id, id)))[0]!;
const tick = (secret?: string) => tickApi(new Request("http://x", { method: "POST", headers: secret ? { "x-cron-secret": secret } : {} }));
const SECRET = "testxtestxtestxtestxtest";
const later = new Date("2030-01-01T00:00:00Z");

beforeEach(() => {
  sendMail.mockClear();
  setTransportForTests({ sendMail });
  vi.stubEnv("DEMO_MODE", "true");
  vi.stubEnv("SEND_ALLOWLIST", "me@mine.example");
  vi.stubEnv("MAIL_TRANSPORT", "simulated");
  vi.stubEnv("CRON_SECRET", SECRET);
  vi.stubEnv("DAILY_SEND_CAP", "15");
});
afterEach(() => { vi.unstubAllEnvs(); setTransportForTests(null); cookieJar.clear(); });

describe("scheduling", () => {
  it("schedules, keeps the schedule across an edit, and unschedules", async () => {
    const s = await setup();
    const res = await schedule(s.draft.id);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("scheduled");
    expect(body.scheduledFor).toBeTruthy();
    const edited = await saveDraft(s.candidate, s.draft.id, { subject: "A new subject line" });
    expect(edited.status).toBe("scheduled");
    expect(edited.scheduledFor).toBe(body.scheduledFor);
    const off = await (await DELETE(new Request("http://x", { method: "DELETE" }), ctx(s.draft.id))).json();
    expect(off.status).toBe("draft");
    expect(off.scheduledFor).toBeNull();
  });

  it("cannot schedule a suppressed or invalid address", async () => {
    const s = await setup();
    await t.db.insert(suppression).values({ value: "ledgerly.example", kind: "domain" });
    expect((await schedule(s.draft.id)).status).toBe(422);
    expect((await row(s.draft.id)).status).toBe("draft");
    await t.db.delete(suppression);
    vi.mocked(getChosenEmail).mockResolvedValue({ address: ADDRESS, class: "invalid", confidence: 0, catchAll: false });
    expect((await schedule(s.draft.id)).status).toBe(422);
  });

  it("asks for confirmation on a risky address, and the confirmation is kept for the tick", async () => {
    const s = await setup();
    vi.mocked(getChosenEmail).mockResolvedValue({ address: ADDRESS, class: "guess", confidence: 40, catchAll: null });
    expect((await schedule(s.draft.id)).status).toBe(409);
    expect((await schedule(s.draft.id, { confirmRisk: true })).status).toBe(200);
    const r = await runTick({ now: later });
    expect(r.sent).toBe(1);
    expect((await row(s.draft.id)).status).toBe("sent");
  });

  it("cannot be scheduled by someone else, or after sending", async () => {
    const s = await setup();
    await schedule(s.draft.id);
    await runTick({ now: later });
    expect((await schedule(s.draft.id)).status).toBe(409);
    await setup();
    expect((await schedule(s.draft.id)).status).toBe(404);
  });
});

describe("tick", () => {
  it("rejects a missing or wrong secret, and refuses when the secret is weak", async () => {
    expect((await tick()).status).toBe(401);
    expect((await tick("wrong-secret-wrong-secret")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "short");
    expect((await tick("short")).status).toBe(503);
    vi.stubEnv("CRON_SECRET", "");
    expect((await tick()).status).toBe(503);
  });

  it("sends a due email once, even with two ticks at the same time, and returns counts only", async () => {
    const s = await setup();
    await schedule(s.draft.id);
    await t.db.update(outreach).set({ scheduledFor: new Date(Date.now() - 60_000) }).where(eq(outreach.id, s.draft.id));
    const [a, b] = await Promise.all([tick(SECRET), tick(SECRET)]);
    const bodies = [await a.json(), await b.json()];
    expect(bodies.reduce((sum, x) => sum + x.sent, 0)).toBe(1);
    expect(Object.keys(bodies[0]).sort()).toEqual(["bounces", "failedSteps", "followUps", "ran", "replies", "returnedToDraft", "sent", "skipped"]);
    expect((await row(s.draft.id)).status).toBe("sent");
    expect((await t.db.select().from(appState).where(eq(appState.key, "cron:tick_lease"))).length).toBe(0);
  });

  it("does not send before the time, and an expired lease does not block", async () => {
    const s = await setup();
    await schedule(s.draft.id);
    expect((await runTick({ now: new Date("2020-01-01T00:00:00Z") })).sent).toBe(0);
    await t.db.insert(appState).values({ key: "cron:tick_lease", value: { owner: "old", until: "2020-01-01T00:00:00Z" } });
    expect((await runTick({ now: later })).sent).toBe(1);
  });

  it("returns the email to draft when the checks fail at send time", async () => {
    const s = await setup();
    await schedule(s.draft.id);
    await t.db.insert(suppression).values({ value: ADDRESS, kind: "email" });
    const r = await runTick({ now: later });
    expect(r.sent).toBe(0);
    expect(r.returnedToDraft).toBe(1);
    const after = await row(s.draft.id);
    expect(after.status).toBe("draft");
    expect(after.notes).toMatch(/stopped/);
  });

  it("never sends a scheduled email for real without the owner", async () => {
    const s = await setup();
    await schedule(s.draft.id);
    vi.stubEnv("DEMO_MODE", "false");
    vi.stubEnv("ALLOW_REAL_SENDS", "yes-i-understand");
    const r = await runTick({ now: later });
    expect(r.sent).toBe(0);
    expect(r.returnedToDraft).toBe(1);
    expect(sendMail).not.toHaveBeenCalled();
    const after = await row(s.draft.id);
    expect(after.status).toBe("draft");
    expect(after.notes).toMatch(/send it yourself/);
  });
});
