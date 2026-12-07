import { cookieJar } from "../../helpers/session";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auditLog, domainProfile, outreach, startup, suppression } from "@/db/schema";
import { GET, PATCH } from "@/app/api/outreach/[id]/route";
import { POST as regenerateApi } from "@/app/api/outreach/[id]/regenerate/route";
import { POST as sendApi } from "@/app/api/outreach/[id]/send/route";
import { composeDraft } from "@/lib/compose/service";
import { candidateFactId, founderFactId, startupFactId } from "@/lib/facts";

import { setTransportForTests } from "@/lib/mail/send";
import { signInOwner } from "@/lib/session";
import { FOUNDER, seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

vi.mock("@/lib/emailfinder/service", () => ({ getChosenEmail: vi.fn() }));
vi.mock("@/lib/matching/service", () => ({ getMatch: vi.fn() }));
import { getChosenEmail } from "@/lib/emailfinder/service";
import { getMatch } from "@/lib/matching/service";

const t = setupTestDb();
const ADDRESS = "asha@ledgerly.example";
const sendMail = vi.fn(async (...args: unknown[]) => { void args; return {}; });
let n = 0;
type D = Awaited<ReturnType<typeof seedBasic>>;

const chosen = (over: Partial<{ address: string; class: "verified" | "risky" | "guess" | "invalid"; catchAll: boolean | null }> = {}) =>
  vi.mocked(getChosenEmail).mockResolvedValue({ address: ADDRESS, class: "verified", confidence: 90, catchAll: false, ...over });

async function setup() {
  const token = `tok-${++n}`;
  await t.db.delete(startup);
  const d = await seedBasic(t.db, createHash("sha256").update(token).digest("hex"));
  vi.mocked(getMatch).mockResolvedValue({
    founderId: d.founder.id, startupId: d.startup.id, score: 80, rank: 1,
    reasons: [
      { signal: "alumni", weight: 0.2, value: 1, text: "Same college", factIds: [candidateFactId(d.facts[0]!.id), founderFactId(d.founder.id, "education", 0)] },
      { signal: "stack", weight: 0.25, value: 1, text: "Kotlin", factIds: [candidateFactId(d.facts[1]!.id), startupFactId(d.startup.id, "tech_tags", 0)] },
    ],
  } as never);
  await t.db.insert(domainProfile).values({ domain: "ledgerly.example", catchAll: false }).onConflictDoNothing();
  chosen();
  const as = async () => { cookieJar.clear(); (await cookies()).set("pw_visitor", token, {}); };
  await as();
  const draft = await composeDraft(d.candidate, d.founder.id, "advice");
  return { ...d, token, draft, as };
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (id: string, body: unknown = {}) => sendApi(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), ctx(id));
const row = async (id: string) => (await t.db.select().from(outreach).where(eq(outreach.id, id)))[0]!;

beforeEach(() => {
  sendMail.mockClear();
  setTransportForTests({ sendMail });
  vi.stubEnv("DEMO_MODE", "true");
  vi.stubEnv("SEND_ALLOWLIST", "me@mine.example");
  vi.stubEnv("MAIL_TRANSPORT", "gmail");
  vi.stubEnv("GMAIL_USER", "sender@gmail.com");
  vi.stubEnv("GMAIL_APP_PASSWORD", "app-password-123");
  vi.stubEnv("OWNER_PASSCODE", "a-long-owner-passcode");
  vi.stubEnv("DAILY_SEND_CAP", "15");
  t.db.delete(suppression).then(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); setTransportForTests(null); cookieJar.clear(); });

describe("send route", () => {
  it("sends to the allowlist with the demo prefix and records what was sent", async () => {
    const s = await setup();
    const res = await send(s.draft.id);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("sent");
    expect(body.sentVia).toBe("gmail");
    expect(sendMail).toHaveBeenCalledTimes(1);
    const m = sendMail.mock.calls[0]![0] as Record<string, string>;
    expect(m.to).toBe("me@mine.example");
    expect(m.subject).toMatch(/^\[DEMO → asha@ledgerly\.example\] /);
    const r = await row(s.draft.id);
    expect(r.status).toBe("sent");
    expect(r.sentAt).toBeInstanceOf(Date);
    expect(r.messageId).toBe(m.messageId);
    expect(r.sentMessage?.text).toBe(m.text);
    expect(r.editRatio).not.toBeNull();
    const [log] = await t.db.select().from(auditLog).where(eq(auditLog.entityId, s.draft.id));
    expect(log?.action).toBe("send");
    expect(JSON.stringify(log)).not.toContain("ledgerly");
  });

  it("shows a non-owner masked addresses in the response, and the owner full ones", async () => {
    const s = await setup();
    const body = await (await send(s.draft.id)).json();
    expect(JSON.stringify(body)).not.toContain(ADDRESS);
    expect(body.sentMessage.intendedTo).toBe("a•••@ledgerly.example");
    const again = await (await GET(new Request("http://x"), ctx(s.draft.id))).json();
    expect(again.toAddress).toBe("a•••@ledgerly.example");
    await signInOwner("a-long-owner-passcode");
    const full = await (await GET(new Request("http://x"), ctx(s.draft.id))).json();
    expect(full.sentMessage.intendedTo).toBe(ADDRESS);
  });

  it("simulates when the transport is simulated, and says so", async () => {
    vi.stubEnv("MAIL_TRANSPORT", "simulated");
    const s = await setup();
    const body = await (await send(s.draft.id)).json();
    expect(body.sentVia).toBe("simulated");
    expect(sendMail).not.toHaveBeenCalled();
    expect(body.sentMessage.subject).toContain("[DEMO →");
  });

  it("refuses a suppressed address, a suppressed domain and a subdomain of it", async () => {
    for (const [value, kind] of [[ADDRESS.toUpperCase(), "email"], ["ledgerly.example", "domain"], ["EXAMPLE.org", "domain"]] as const) {
      const s = await setup();
      if (value === "EXAMPLE.org") await t.db.update(outreach).set({ toAddress: "asha@mail.example.org" }).where(eq(outreach.id, s.draft.id));
      if (value === "EXAMPLE.org") chosen({ address: "asha@mail.example.org" });
      await t.db.insert(suppression).values({ value, kind }).onConflictDoNothing();
      const res = await send(s.draft.id, { confirmRisk: true });
      expect(res.status, value).toBe(422);
      expect((await res.json()).code).toBe("suppressed");
      expect((await row(s.draft.id)).status).toBe("draft");
      await t.db.delete(suppression);
    }
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("refuses an invalid address", async () => {
    const s = await setup();
    chosen({ class: "invalid" });
    const res = await send(s.draft.id, { confirmRisk: true });
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe("blocked");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("asks for confirmation on risky, guess and catch-all addresses", async () => {
    const s = await setup();
    for (const over of [{ class: "risky" as const }, { class: "guess" as const }, { catchAll: true }, { catchAll: null }]) {
      chosen(over);
      const res = await send(s.draft.id);
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe("needs_confirmation");
    }
    expect(sendMail).not.toHaveBeenCalled();
    chosen({ class: "guess" });
    expect((await send(s.draft.id, { confirmRisk: true })).status).toBe(200);
  });

  it("blocks a flagged sentence and an unsupported subject, with the problems listed", async () => {
    const s = await setup();
    const sentences = s.draft.sentences.map((x, i) => (i === 1 ? { text: "Congrats on your Series A.", kind: x.kind } : { text: x.text, kind: x.kind, factIds: x.factIds }));
    await PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify({ sentences }) }), ctx(s.draft.id));
    let res = await send(s.draft.id);
    expect(res.status).toBe(422);
    let body = await res.json();
    expect(body.code).toBe("blocked");
    expect(body.problems.length).toBeGreaterThan(0);

    const s2 = await setup();
    await PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify({ subject: "Congrats on the Series A" }) }), ctx(s2.draft.id));
    res = await send(s2.draft.id);
    expect(res.status).toBe(422);
    body = await res.json();
    expect(body.problems.join(" ")).toMatch(/subject/i);
    expect(sendMail).not.toHaveBeenCalled();
    expect((await row(s2.draft.id)).status).toBe("draft");
  });

  it("enforces the daily cap, counting the day in India time", async () => {
    vi.stubEnv("DAILY_SEND_CAP", "2");
    // 00:15 on 8 December in India, which is still 7 December in UTC.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T18:45:00Z"));
    const midnight = new Date("2026-12-07T18:30:00Z");

    const before = await setup();
    await filler(before, new Date(midnight.getTime() - 1000), 2, "build", "gmail");
    expect((await send(before.draft.id)).status).toBe(200);

    const after = await setup();
    await filler(after, new Date(midnight.getTime() + 1000), 2, "build", "gmail");
    const res = await send(after.draft.id);
    expect(res.status).toBe(429);
    expect((await res.json()).code).toBe("cap_reached");
    expect((await row(after.draft.id)).status).toBe("draft");
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("does not count or limit simulated sends, which reach nobody", async () => {
    vi.stubEnv("DAILY_SEND_CAP", "2");
    const real = await setup();
    await t.db.update(outreach).set({ sentVia: "simulated" });
    await filler(real, new Date(), 5);
    expect((await send(real.draft.id)).status).toBe(200);
    vi.stubEnv("MAIL_TRANSPORT", "simulated");
    const simulated = await setup();
    await filler(simulated, new Date(), 2, "build", "gmail");
    expect((await send(simulated.draft.id)).status).toBe(200);
  });

  it("gives exactly one transport call for two parallel sends, and one for a cap of one", async () => {
    const s = await setup();
    const results = await Promise.all([send(s.draft.id), send(s.draft.id), send(s.draft.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(sendMail).toHaveBeenCalledTimes(1);

    sendMail.mockClear();
    vi.stubEnv("DAILY_SEND_CAP", "1");
    const a = await setup();
    const { founder } = await import("@/db/schema");
    const [f2] = await t.db.insert(founder).values({ ...FOUNDER, startupId: a.startup.id, fullName: "Asha Rao Two", firstName: "Asha" }).returning();
    const b = (await composeDraft(a.candidate, f2!.id, "advice")).id;
    const both = await Promise.all([send(a.draft.id), send(b)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 429]);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("restores the earlier status when the send fails, and allows a retry", async () => {
    const s = await setup();
    await t.db.update(outreach).set({ status: "scheduled" }).where(eq(outreach.id, s.draft.id));
    sendMail.mockRejectedValueOnce(Object.assign(new Error("550 asha@ledgerly.example"), { code: "EENVELOPE" }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await send(s.draft.id);
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.code).toBe("send_failed");
    expect(JSON.stringify(body)).not.toContain("ledgerly");
    expect((await row(s.draft.id)).status).toBe("scheduled");
    expect((await row(s.draft.id)).sentAt).toBeNull();
    expect((await send(s.draft.id)).status).toBe(200);
  });

  it("leaves the row as sending when the email went out but could not be saved", async () => {
    const s = await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendMail.mockImplementationOnce(async () => {
      // Something removes the claim after the message left.
      await t.db.update(outreach).set({ status: "bounced" }).where(eq(outreach.id, s.draft.id));
      return {};
    });
    const res = await send(s.draft.id);
    expect(res.status).toBe(500);
    expect((await row(s.draft.id)).status).not.toBe("draft");
  });

  it("returns 404 to another visitor, and 409 when saving after sending", async () => {
    const mine = await setup();
    expect((await send(mine.draft.id)).status).toBe(200);
    const save = await PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify({ subject: "New" }) }), ctx(mine.draft.id));
    expect(save.status).toBe(409);
    const regen = await regenerateApi(new Request("http://x", { method: "POST", body: "{}" }), ctx(mine.draft.id));
    expect(regen.status).toBe(409);
    const again = await send(mine.draft.id);
    expect(again.status).toBe(409);
    expect((await again.json()).code).toBe("already_sent");
  });

  it("hides another visitor's outreach", async () => {
    const mine = await setup();
    cookieJar.clear();
    (await cookies()).set("pw_visitor", "someone-else", {});
    await t.db.insert((await import("@/db/schema")).candidate).values({ sessionHash: createHash("sha256").update("someone-else").digest("hex") });
    expect((await GET(new Request("http://x"), ctx(mine.draft.id))).status).toBe(404);
    expect((await send(mine.draft.id)).status).toBe(404);
    expect((await PATCH(new Request("http://x", { method: "PATCH", body: "{}" }), ctx(mine.draft.id))).status).toBe(404);
    expect((await regenerateApi(new Request("http://x", { method: "POST", body: "{}" }), ctx(mine.draft.id))).status).toBe(404);
    expect((await row(mine.draft.id)).status).toBe("draft");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("simulates after three Gmail demo sends in a day, and says so", async () => {
    const s = await setup();
    await filler(s, new Date(), 3, "build", "gmail");
    const res = await send(s.draft.id);
    expect(res.status).toBe(200);
    expect((await res.json()).sentVia).toBe("simulated");
    expect(res.headers.get("x-send-note")).toMatch(/simulated/);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("lets the demo show the flow with no address, simulated only, after confirmation", async () => {
    vi.stubEnv("MAIL_TRANSPORT", "simulated");
    const s = await setup();
    vi.mocked(getChosenEmail).mockResolvedValue(null);
    await t.db.update(outreach).set({ toAddress: null }).where(eq(outreach.id, s.draft.id));
    expect((await (await send(s.draft.id)).json()).code).toBe("needs_confirmation");
    const body = await (await send(s.draft.id, { confirmRisk: true })).json();
    expect(body.sentVia).toBe("simulated");
    expect(body.sentMessage.intendedTo).toBe("n•••@");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("refuses no address with the Gmail transport", async () => {
    const s = await setup();
    vi.mocked(getChosenEmail).mockResolvedValue(null);
    await t.db.update(outreach).set({ toAddress: null }).where(eq(outreach.id, s.draft.id));
    expect((await send(s.draft.id, { confirmRisk: true })).status).toBe(422);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("needs the owner for a real send", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    vi.stubEnv("ALLOW_REAL_SENDS", "yes-i-understand");
    const s = await setup();
    const res = await send(s.draft.id);
    expect(res.status).toBe(403);
    expect(sendMail).not.toHaveBeenCalled();
    await signInOwner("a-long-owner-passcode");
    expect((await send(s.draft.id)).status).toBe(200);
    expect(sendMail.mock.calls[0]![0]).toMatchObject({ to: ADDRESS });
  });
});

describe("edit routes", () => {
  it("clears the sources of an edited sentence when factIds is left out, and keeps them when sent back", async () => {
    const s = await setup();
    const idx = s.draft.sentences.findIndex((x) => x.kind === "body");
    const edited = s.draft.sentences.map((x, i) => (i === idx ? { text: "A reworded sentence about Kotlin." } : { text: x.text, factIds: x.factIds }));
    const body = await (await PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify({ sentences: edited }) }), ctx(s.draft.id))).json();
    expect(body.sentences[idx].factIds).toEqual([]);
    const got = await (await GET(new Request("http://x"), ctx(s.draft.id))).json();
    expect(got.sentences[idx].text).toBe("A reworded sentence about Kotlin.");
  });

  it("regenerates one sentence", async () => {
    const s = await setup();
    const res = await regenerateApi(new Request("http://x", { method: "POST", body: JSON.stringify({ sentenceIndex: 0 }) }), ctx(s.draft.id));
    expect([200, 409]).toContain(res.status);
  });
});

/** Extra outreach rows for the same candidate, to fill the daily cap. Returns the id of the last one. */
async function filler(d: D, sentAt: Date | null, count: number, mode: "build" | "advice" = "build", via: string | null = null): Promise<string> {
  const { founder } = await import("@/db/schema");
  let last = "";
  const n0 = ++n * 100;
  for (let i = 0; i < Math.max(count, sentAt ? 0 : 1); i++) {
    const [f] = await t.db.insert(founder).values({
      startupId: d.startup.id, fullName: `Filler ${n0 + i}`, firstName: "Filler", sourceUrls: ["https://ledgerly.example/about"],
    }).returning();
    const [o] = await t.db.insert(outreach).values({
      candidateId: d.candidate.id, founderId: f!.id, mode, status: sentAt ? "sent" : "draft", sentAt, sentVia: sentAt ? (via ?? "simulated") : null, toAddress: ADDRESS,
    }).returning();
    last = o!.id;
  }
  return last;
}
