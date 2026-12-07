import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { cookieJar } from "../../helpers/session";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { candidate, founder, outreach, proofPage, proofView, startup } from "@/db/schema";
import { GET as exportCsv } from "@/app/api/outreach/export/route";
import { POST as viewApi } from "@/app/api/proof/view/route";
import { PATCH as statusApi } from "@/app/api/outreach/[id]/status/route";
import { loadProofPage } from "@/lib/tracking/page-data";
import { ensureProofPage } from "@/lib/tracking/proof-page";
import { signRenderToken } from "@/lib/tracking/token";
import { logHit, recordRealView, ViewRejected } from "@/lib/tracking/views";
import { FOUNDER, seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();
const BROWSER = { ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0 Safari/537.36", ip: "1.2.3.4" };
let n = 0;

async function setup(status: "draft" | "sent" | "replied" = "sent") {
  const token = `tok-${++n}`;
  // The fixture's startup domain is unique, so move earlier ones aside.
  await t.db.update(startup).set({ domain: sql`'old-' || ${n} || '-' || ${startup.id} || '.example'` }).where(eq(startup.domain, "ledgerly.example"));
  const d = await seedBasic(t.db, createHash("sha256").update(token).digest("hex"));
  const [o] = await t.db.insert(outreach).values({ candidateId: d.candidate.id, founderId: d.founder.id, mode: "advice", status, sentAt: status === "draft" ? null : new Date(), toAddress: "asha@ledgerly.example" }).returning();
  const page = await ensureProofPage(d.candidate.id, o!.id);
  return { ...d, token, o: o!, page };
}
const asVisitor = async (token: string) => { cookieJar.clear(); (await cookies()).set("pw_visitor", token, {}); };
const status = async (id: string) => (await t.db.select().from(outreach).where(eq(outreach.id, id)))[0]!.status;
const post = (body: unknown, ua = BROWSER.ua) => viewApi(new Request("http://x/api/proof/view", { method: "POST", body: JSON.stringify(body), headers: { "user-agent": ua, "x-forwarded-for": BROWSER.ip } }));
const patch = (id: string, body: unknown) => statusApi(new Request("http://x", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
const oldToken = (slug: string) => signRenderToken(slug, Date.now() - 6000);

beforeEach(() => cookieJar.clear());

describe("proof page data", () => {
  it("holds nothing from the founder, whatever the founder fields are", async () => {
    const s = await setup();
    await t.db.update(startup).set({ whyIWant: `Because ${FOUNDER.fullName} went to ${FOUNDER.education[0]}` }).where(eq(startup.id, s.startup.id));
    await t.db.update(candidate).set({ goals: { roles: ["backend intern"], stages: [], cities: [], remoteOk: true, domains: ["fintech"], wantToLearn: "how ledgers stay consistent" } }).where(eq(candidate.id, s.candidate.id));
    const data = await loadProofPage(s.page.slug);
    expect(data).not.toBeNull();
    const text = JSON.stringify(data);
    const founderValues = [FOUNDER.fullName, FOUNDER.firstName, FOUNDER.lastName, FOUNDER.role, ...FOUNDER.education, ...FOUNDER.priorCompanies, ...FOUNDER.communities];
    for (const v of founderValues) expect(text).not.toContain(v);
    expect(data!.items.map((i) => i.title)).toEqual(["Faster offset commits in Kafka"]);
    expect(data!.inCommon.join(" ")).toContain("Kotlin");
    expect(data!.inCommon.join(" ")).toContain("apache/kafka");
    expect(data!.why).toContain("Ledgerly");
    expect(data!.why).not.toContain("Because");
  });

  it("has no why when there is nothing true to say", async () => {
    const s = await setup();
    await t.db.update(startup).set({ techTags: [], ossDependencies: [] }).where(eq(startup.id, s.startup.id));
    const data = await loadProofPage(s.page.slug);
    expect(data!.why).toBeNull();
  });

  it("treats unknown, expired and revoked the same", async () => {
    const s = await setup();
    expect(await loadProofPage("doesnotexist")).toBeNull();
    expect(await loadProofPage("../../x")).toBeNull();
    await t.db.update(proofPage).set({ revoked: true }).where(eq(proofPage.id, s.page.id));
    expect(await loadProofPage(s.page.slug)).toBeNull();
    await t.db.update(proofPage).set({ revoked: false, expiresAt: new Date(Date.now() - 1000) }).where(eq(proofPage.id, s.page.id));
    expect(await loadProofPage(s.page.slug)).toBeNull();
  });
});

describe("view tracking", () => {
  it("logs a page load as not real, with a hash and no raw user agent", async () => {
    const s = await setup();
    await logHit(s.page.id, s.page.slug, BROWSER);
    const [v] = await t.db.select().from(proofView).where(eq(proofView.proofPageId, s.page.id));
    expect(v).toMatchObject({ isReal: false, isBot: false });
    expect(JSON.stringify(v)).not.toContain("Mozilla");
    expect(JSON.stringify(v)).not.toContain(BROWSER.ip);
    await logHit(s.page.id, s.page.slug, { ua: "curl/8.4.0", ip: "" });
    expect((await t.db.select().from(proofView).where(eq(proofView.proofPageId, s.page.id))).at(-1)?.isBot).toBe(true);
  });

  it("never makes a real view for curl", async () => {
    const s = await setup();
    const res = await post({ slug: s.page.slug, token: oldToken(s.page.slug) }, "curl/8.4.0");
    expect((await res.json()).counted).toBe(false);
    expect(await t.db.select().from(proofView).where(eq(proofView.isReal, true))).toHaveLength(0);
    expect(await status(s.o.id)).toBe("sent");
  });

  it("rejects a forged or too-early token", async () => {
    const s = await setup();
    expect((await post({ slug: s.page.slug, token: "123.abc" })).status).toBe(400);
    expect((await post({ slug: s.page.slug, token: signRenderToken(s.page.slug) })).status).toBe(400);
    expect((await post({ slug: s.page.slug })).status).toBe(400);
    await expect(recordRealView(s.page.slug, signRenderToken(s.page.slug), 5000, BROWSER)).rejects.toBeInstanceOf(ViewRejected);
    expect(await status(s.o.id)).toBe("sent");
  });

  it("counts once per 30 minutes and moves sent to viewed once", async () => {
    const s = await setup();
    const slug = s.page.slug;
    const a = await (await post({ slug, token: oldToken(slug), dwellMs: 5000 })).json();
    expect(a.counted).toBe(true);
    expect(await status(s.o.id)).toBe("viewed");
    const b = await (await post({ slug, token: oldToken(slug), dwellMs: 5000 })).json();
    expect(b.counted).toBe(false);
    const real = await t.db.select().from(proofView).where(eq(proofView.isReal, true));
    expect(real).toHaveLength(1);
    expect(real[0]!.dwellMs).toBeGreaterThanOrEqual(4000);
    const later = Date.now() + 31 * 60_000;
    const c = await recordRealView(slug, signRenderToken(slug, later - 6000), 5000, BROWSER, later);
    expect(c).toEqual({ found: true, counted: true });
  });

  it("clamps the claimed dwell to what really passed", async () => {
    const s = await setup();
    await post({ slug: s.page.slug, token: oldToken(s.page.slug), dwellMs: 99_999_999 });
    const [v] = await t.db.select().from(proofView).where(eq(proofView.isReal, true));
    expect(v!.dwellMs).toBeLessThan(60_000);
  });

  it("does not overwrite replied, and a view before sending changes nothing", async () => {
    const r = await setup("replied");
    await post({ slug: r.page.slug, token: oldToken(r.page.slug) });
    expect(await status(r.o.id)).toBe("replied");
    const d = await setup("draft");
    const res = await post({ slug: d.page.slug, token: oldToken(d.page.slug) });
    expect((await res.json()).counted).toBe(false);
    expect(await status(d.o.id)).toBe("draft");
  });

  it("returns 404 for unknown, expired and revoked pages", async () => {
    const s = await setup();
    expect((await post({ slug: "unknownslug", token: "1.x" })).status).toBe(404);
    await t.db.update(proofPage).set({ revoked: true }).where(eq(proofPage.id, s.page.id));
    expect((await post({ slug: s.page.slug, token: oldToken(s.page.slug) })).status).toBe(404);
  });

  it("logs clicks only for items on the page", async () => {
    const s = await setup();
    const slug = s.page.slug;
    const token = signRenderToken(slug);
    const ok = await (await post({ slug, token, clickedProofId: s.proof[0]!.id })).json();
    expect(ok.counted).toBe(true);
    const other = await (await post({ slug, token, clickedProofId: crypto.randomUUID() })).json();
    expect(other.counted).toBe(false);
    const rows = await t.db.select().from(proofView).where(eq(proofView.proofPageId, s.page.id));
    expect(rows.filter((r) => r.clickedProofId)).toHaveLength(1);
    expect(rows.every((r) => !r.isReal)).toBe(true);
  });
});

describe("status API", () => {
  it("applies allowed moves, notes and the link switch", async () => {
    const s = await setup();
    await asVisitor(s.token);
    const res = await patch(s.o.id, { status: "replied", notes: "  call Friday  ", proofRevoked: true });
    expect(await res.json()).toMatchObject({ status: "replied", notes: "call Friday", proofRevoked: true });
    expect((await t.db.select().from(proofPage).where(eq(proofPage.id, s.page.id)))[0]!.revoked).toBe(true);
    expect((await patch(s.o.id, { proofRevoked: false })).status).toBe(200);
  });

  it("refuses moves the visitor may not make", async () => {
    const d = await setup("draft");
    await asVisitor(d.token);
    expect((await patch(d.o.id, { status: "viewed" })).status).toBe(409);
    expect((await patch(d.o.id, { status: "sent" })).status).toBe(409);
    const s = await setup();
    await asVisitor(s.token);
    expect((await patch(s.o.id, { status: "scheduled" })).status).toBe(409);
    expect((await patch(s.o.id, { status: "nonsense" })).status).toBe(400);
    expect(await status(s.o.id)).toBe("sent");
  });

  it("is isolated per visitor", async () => {
    const a = await setup();
    const b = await setup();
    await asVisitor(b.token);
    expect((await patch(a.o.id, { notes: "mine now" })).status).toBe(404);
    expect((await patch("not-a-uuid", { notes: "x" })).status).toBe(404);
    cookieJar.clear();
    expect((await patch(a.o.id, { notes: "x" })).status).toBe(401);
    expect((await t.db.select().from(outreach).where(eq(outreach.id, a.o.id)))[0]!.notes).toBeNull();
  });
});

describe("csv export", () => {
  it("has no founder addresses, escapes formulas and only lists the visitor's own rows", async () => {
    const a = await setup();
    await t.db.update(outreach).set({ notes: "=HYPERLINK(\"http://evil\")", subject: "Hi, there" }).where(eq(outreach.id, a.o.id));
    await t.db.update(founder).set({ fullName: "Asha Rao" }).where(eq(founder.id, a.founder.id));
    await setup();
    await asVisitor(a.token);
    const csv = await (await exportCsv()).text();
    expect(csv).not.toContain("asha@ledgerly.example");
    expect(csv).not.toContain("@ledgerly");
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain('"Hi, there"');
    expect(csv.trim().split("\r\n")).toHaveLength(2);
  });
});
