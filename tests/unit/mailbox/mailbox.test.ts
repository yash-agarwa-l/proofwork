import { cookieJar } from "../../helpers/session";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appState, emailCandidate, outreach, startup, suppression, followUp } from "@/db/schema";
import { checkMailbox } from "@/lib/mailbox";
import type { MailboxClient, MailboxQuery, RawMessage } from "@/lib/mailbox";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();
const ADDRESS = "asha@ledgerly.example";
const MSG = "11111111-aaaa@gmail.com";
let n = 0;

interface Stored { msg: RawMessage; matches: (q: MailboxQuery) => boolean }
class FakeMailbox implements MailboxClient {
  searches: MailboxQuery[] = [];
  fetched: number[] = [];
  closed = 0;
  /** uid -> message. uid 99 is an unrelated message that must never be fetched. */
  store = new Map<number, Stored>();
  add(uid: number, msg: Partial<RawMessage>, matches: (q: MailboxQuery) => boolean) {
    this.store.set(uid, { msg: { messageId: `<reply-${uid}@x>`, from: ADDRESS, headers: {}, text: "", ...msg }, matches });
  }
  async search(q: MailboxQuery) { this.searches.push(q); return [...this.store].filter(([, s]) => s.matches(q)).map(([u]) => u); }
  async fetch(uid: number) { this.fetched.push(uid); return this.store.get(uid)?.msg ?? null; }
  async close() { this.closed++; }
}
const replyTo = (id: string) => (q: MailboxQuery) => !!q.header && q.header.value === id;
const bounceOf = (id: string) => (q: MailboxQuery) => !!q.from && /mailer-daemon/.test(q.from) && q.contains === id;

async function seed(over: { sentTo?: string; sentVia?: string; status?: "sent" | "viewed" } = {}) {
  await t.db.delete(startup);
  await t.db.delete(suppression);
  await t.db.delete(appState);
  const d = await seedBasic(t.db);
  await t.db.insert(emailCandidate).values({ founderId: d.founder.id, address: ADDRESS, pattern: "first", class: "verified", confidence: 90, chosen: true });
  const [o] = await t.db.insert(outreach).values({
    candidateId: d.candidate.id, founderId: d.founder.id, mode: "advice", subject: "Hi", body: "Hello", toAddress: ADDRESS,
    status: over.status ?? "sent", sentAt: new Date(), messageId: `<${MSG}>`, sentVia: over.sentVia ?? "gmail",
    sentMessage: { from: "a", to: over.sentTo ?? ADDRESS, intendedTo: ADDRESS, subject: "Hi", text: "Hello" },
  }).returning();
  void ++n;
  return { ...d, o: o! };
}
const get = async (id: string) => (await t.db.select().from(outreach).where(eq(outreach.id, id)))[0]!;

beforeEach(() => {
  vi.stubEnv("MAIL_TRANSPORT", "gmail");
  vi.stubEnv("GMAIL_USER", "me@gmail.com");
  vi.stubEnv("GMAIL_APP_PASSWORD", "app-password-123");
  vi.stubEnv("DEMO_MODE", "false");
  vi.stubEnv("ALLOW_REAL_SENDS", "yes-i-understand");
  vi.stubEnv("LLM_PROVIDER", "template");
  cookieJar.clear();
});
afterEach(() => vi.unstubAllEnvs());

describe("reply detection", () => {
  it("matches by header only, fetches nothing else, and closes", async () => {
    const s = await seed();
    const mb = new FakeMailbox();
    mb.add(1, { text: "Happy to chat, call me tomorrow.\n\n> quoted words" }, replyTo(MSG));
    mb.add(99, { text: "private mail" }, () => false);
    const r = await checkMailbox({ client: mb });
    expect(r.replies).toBe(1);
    expect(mb.fetched).toEqual([1]);
    expect(mb.closed).toBe(1);
    for (const q of mb.searches) expect(q.header?.name ?? q.from).toBeTruthy();
    const o = await get(s.o.id);
    expect(o.status).toBe("replied");
    expect(o.replyClass).toBe("positive");
    expect(o.replySnippet).toBe("Happy to chat, call me tomorrow.");
  });

  it("treats a bare no as not interested and suppresses the founder, not the demo inbox", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("SEND_ALLOWLIST", "me@mine.example");
    const s = await seed({ sentTo: "me@mine.example" });
    const mb = new FakeMailbox();
    mb.add(1, { text: "No.\n\nOn Mon, Dev wrote:\n> hi" }, replyTo(MSG));
    await checkMailbox({ client: mb });
    expect((await get(s.o.id)).status).toBe("declined");
    const values = (await t.db.select().from(suppression)).map((x) => x.value);
    expect(values).toEqual([ADDRESS]);
  });

  it("never suppresses the candidate's own address", async () => {
    const s = await seed();
    await t.db.update(outreach).set({ toAddress: "dev@example.com" }).where(eq(outreach.id, s.o.id));
    const mb = new FakeMailbox();
    mb.add(1, { text: "please stop emailing me" }, replyTo(MSG));
    await checkMailbox({ client: mb });
    expect((await get(s.o.id)).status).toBe("declined");
    expect(await t.db.select().from(suppression)).toHaveLength(0);
  });

  it("records an auto-reply and changes nothing else", async () => {
    const s = await seed();
    const mb = new FakeMailbox();
    mb.add(1, { text: "I am away.", headers: { "auto-submitted": "auto-replied" } }, replyTo(MSG));
    await checkMailbox({ client: mb });
    const o = await get(s.o.id);
    expect(o.status).toBe("sent");
    expect(o.replyClass).toBe("auto_reply");
    expect(await t.db.select().from(suppression)).toHaveLength(0);
  });

  it("does not count our own follow-up in the demo inbox as a reply", async () => {
    const s = await seed();
    await t.db.insert(followUp).values({ outreachId: s.o.id, number: 1, reason: "New proof", body: "Hi", status: "sent", sentAt: new Date(), messageId: "<follow-1@gmail.com>", sentVia: "gmail" });
    const mb = new FakeMailbox();
    mb.add(1, { messageId: "<follow-1@gmail.com>", text: "Happy to share something new." }, replyTo(MSG));
    expect((await checkMailbox({ client: mb })).replies).toBe(0);
    expect((await get(s.o.id)).status).toBe("sent");
  });

  it("has no second effect when the same message is processed twice", async () => {
    const s = await seed();
    const mb = new FakeMailbox();
    mb.add(1, { text: "Sounds good, happy to talk." }, replyTo(MSG));
    expect((await checkMailbox({ client: mb })).replies).toBe(1);
    await t.db.update(outreach).set({ status: "sent", replyClass: null, replySnippet: null }).where(eq(outreach.id, s.o.id));
    expect((await checkMailbox({ client: mb })).replies).toBe(0);
    expect((await get(s.o.id)).status).toBe("sent");
  });

  it("does not move a later status back", async () => {
    const s = await seed();
    await t.db.update(outreach).set({ status: "meeting" }).where(eq(outreach.id, s.o.id));
    const mb = new FakeMailbox();
    mb.add(1, { text: "thanks" }, replyTo(MSG));
    await checkMailbox({ client: mb });
    expect((await get(s.o.id)).status).toBe("meeting");
  });

  it("skips simulated sends and does nothing when the transport is simulated", async () => {
    await seed({ sentVia: "simulated" });
    const mb = new FakeMailbox();
    expect((await checkMailbox({ client: mb })).searched).toBe(0);
    expect(mb.searches).toHaveLength(0);
    vi.stubEnv("MAIL_TRANSPORT", "simulated");
    expect((await checkMailbox()).active).toBe(false);
  });
});

describe("bounces", () => {
  it("marks the outreach bounced and the address invalid", async () => {
    const s = await seed();
    const mb = new FakeMailbox();
    mb.add(5, { from: "mailer-daemon@googlemail.com", text: `Delivery failed for ${MSG}` }, bounceOf(MSG));
    mb.add(99, { text: "private" }, () => false);
    const r = await checkMailbox({ client: mb });
    expect(r.bounces).toBe(1);
    expect(mb.fetched).toEqual([5]);
    expect((await get(s.o.id)).status).toBe("bounced");
    const [c] = await t.db.select().from(emailCandidate);
    expect(c!.class).toBe("invalid");
    expect(c!.confidence).toBe(0);
  });

  it("ignores a bounce that does not contain our message id", async () => {
    const s = await seed();
    const mb = new FakeMailbox();
    mb.add(5, { from: "mailer-daemon@googlemail.com", text: "Delivery failed for something else" }, bounceOf(MSG));
    expect((await checkMailbox({ client: mb })).bounces).toBe(0);
    expect((await get(s.o.id)).status).toBe("sent");
  });

  it("in demo mode records the bounce on the outreach only", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("SEND_ALLOWLIST", "me@mine.example");
    const s = await seed({ sentTo: "me@mine.example" });
    const mb = new FakeMailbox();
    mb.add(5, { from: "mailer-daemon@googlemail.com", text: `failed ${MSG}` }, bounceOf(MSG));
    await checkMailbox({ client: mb });
    expect((await get(s.o.id)).status).toBe("bounced");
    const [c] = await t.db.select().from(emailCandidate);
    expect(c!.class).toBe("verified");
    expect(c!.confidence).toBe(90);
  });
});
