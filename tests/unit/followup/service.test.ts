import { cookieJar } from "../../helpers/session";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { followUp, outreach, proofItem, startup, suppression } from "@/db/schema";
import { POST as createApi, PATCH as saveApi } from "@/app/api/outreach/[id]/follow-up/route";
import { POST as sendApi } from "@/app/api/outreach/[id]/follow-up/send/route";
import { suggestFollowUps } from "@/lib/followup/service";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

vi.mock("@/lib/emailfinder/service", () => ({ getChosenEmail: vi.fn(async () => ({ address: "asha@ledgerly.example", class: "verified", confidence: 90, catchAll: false })) }));

const t = setupTestDb();
const ist = (s: string) => new Date(`${s}+05:30`);
const SENT = ist("2026-12-01T10:00:00");
const NOW = ist("2026-12-08T12:00:00");
let n = 0;

beforeEach(() => {
  vi.stubEnv("DEMO_MODE", "true");
  vi.stubEnv("MAIL_TRANSPORT", "simulated");
  vi.stubEnv("LLM_PROVIDER", "template");
});

async function setup(opts: { status?: "sent" | "replied"; newProof?: boolean } = {}) {
  const token = `ftok-${++n}`;
  await t.db.update(startup).set({ domain: `old-${n}.example` }).where(eq(startup.domain, "ledgerly.example"));
  const d = await seedBasic(t.db, createHash("sha256").update(token).digest("hex"));
  await t.db.update(proofItem).set({ createdAt: ist("2026-11-15T10:00:00") }).where(eq(proofItem.candidateId, d.candidate.id));
  if (opts.newProof !== false) {
    await t.db.insert(proofItem).values({ candidateId: d.candidate.id, kind: "repo", title: "Ledger audit tool", url: "https://github.example/audit", summary: "Checks double entry", skills: ["Kotlin"], verified: true, createdAt: ist("2026-12-03T10:00:00") });
  }
  const [o] = await t.db.insert(outreach).values({
    candidateId: d.candidate.id, founderId: d.founder.id, mode: "advice", status: opts.status ?? "sent", sentAt: SENT, subject: "Kafka commits and Ledgerly",
    toAddress: "asha@ledgerly.example", sentVia: "simulated",
  }).returning();
  const as = async () => { cookieJar.clear(); (await cookies()).set("pw_visitor", token, {}); };
  await as();
  return { ...d, o: o!, token, as };
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (body: unknown, method = "POST") => new Request("http://x", { method, body: JSON.stringify(body) });
const drafts = (id: string) => t.db.select().from(followUp).where(eq(followUp.outreachId, id));

beforeEach(() => cookieJar.clear());

describe("suggestions", () => {
  it("makes one grounded draft when there is something new and it is due, once", async () => {
    const s = await setup();
    expect((await suggestFollowUps(ist("2026-12-04T12:00:00"))).created).toBe(0);
    expect((await suggestFollowUps(NOW)).created).toBeGreaterThanOrEqual(1);
    await suggestFollowUps(NOW);
    const rows = await drafts(s.o.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ number: 1, status: "draft" });
    expect(rows[0]!.sentences[1]!.text).toContain("Ledger audit tool");
    expect(rows[0]!.body).toContain("won't follow up");
    expect(rows[0]!.body).not.toMatch(/just following up|bumping/i);
  });

  it("stays quiet with nothing new, after a reply, and for a suppressed address", async () => {
    const quiet = await setup({ newProof: false });
    const replied = await setup({ status: "replied" });
    const blocked = await setup();
    await t.db.insert(suppression).values({ value: "ledgerly.example", kind: "domain" });
    await suggestFollowUps(NOW);
    for (const s of [quiet, replied, blocked]) expect(await drafts(s.o.id)).toHaveLength(0);
    await t.db.delete(suppression);
  });

  it("needs the user's own words to override nothing-new", async () => {
    const s = await setup({ newProof: false });
    expect((await createApi(req({}), ctx(s.o.id))).status).toBe(409);
    const res = await createApi(req({ manualText: "I spent the weekend on a ledger audit tool." }), ctx(s.o.id));
    expect(res.status).toBe(201);
    expect((await drafts(s.o.id))[0]!.sentences[1]!.kind).toBe("opinion");
  });
});

describe("sending", () => {
  it("sends once as a reply, counts it, and is isolated per visitor", async () => {
    const s = await setup();
    await suggestFollowUps(NOW);
    const other = await setup();
    await other.as();
    expect((await sendApi(req({ number: 1 }), ctx(s.o.id))).status).toBe(404);
    await s.as();
    const bad = await saveApi(req({ number: 1, texts: ["Hi Asha,", "Just following up on my note.", "Short call?", "Thanks,"] }, "PATCH"), ctx(s.o.id));
    expect(bad.status).toBe(200);
    expect((await sendApi(req({ number: 1 }), ctx(s.o.id))).status).toBe(422);
    const [d] = await drafts(s.o.id);
    await t.db.update(followUp).set({ sentences: d!.sentences.map((x, i) => (i === 1 ? { ...x, text: "Since my last note I shipped Ledger audit tool." } : x)) }).where(eq(followUp.id, d!.id));
    const ok = await sendApi(req({ number: 1 }), ctx(s.o.id));
    expect(ok.status).toBe(200);
    const [sent] = await drafts(s.o.id);
    expect(sent).toMatchObject({ status: "sent", sentVia: "simulated" });
    expect(sent!.sentMessage!.subject).toContain("Re: Kafka commits and Ledgerly");
    expect((await t.db.select().from(outreach).where(eq(outreach.id, s.o.id)))[0]!.followUpCount).toBe(1);
    expect((await sendApi(req({ number: 1 }), ctx(s.o.id))).status).toBe(409);
  });

  it("does not send after a reply", async () => {
    const s = await setup();
    await suggestFollowUps(NOW);
    await t.db.update(outreach).set({ status: "replied" }).where(eq(outreach.id, s.o.id));
    expect((await sendApi(req({ number: 1 }), ctx(s.o.id))).status).toBe(409);
    expect((await drafts(s.o.id))[0]!.status).toBe("draft");
  });
});
