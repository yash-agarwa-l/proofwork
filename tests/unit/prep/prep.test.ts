import { cookieJar } from "../../helpers/session";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { outreach, startup } from "@/db/schema";
import { GET } from "@/app/api/outreach/[id]/prep/route";
import type { FactRef } from "@/lib/contracts";
import { groundedQuestions } from "@/lib/prep/service";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

vi.mock("@/lib/matching/service", () => ({ getFounderProfile: vi.fn() }));
import { getFounderProfile } from "@/lib/matching/service";

const t = setupTestDb();
let n = 0;

beforeEach(() => vi.stubEnv("LLM_PROVIDER", "template"));

async function setup(status: "sent" | "replied") {
  const token = `ptok-${++n}`;
  await t.db.update(startup).set({ domain: `old-${n}.example` }).where(eq(startup.domain, "ledgerly.example"));
  const d = await seedBasic(t.db, createHash("sha256").update(token).digest("hex"));
  const [o] = await t.db.insert(outreach).values({ candidateId: d.candidate.id, founderId: d.founder.id, mode: "advice", status, sentAt: new Date() }).returning();
  const sf: FactRef[] = [
    { id: `startup:${d.startup.id}:one_liner`, owner: "startup", text: "Ledgerly: Open-source ledgers for Indian lenders", sourceUrl: "https://ledgerly.example" },
    { id: `startup:${d.startup.id}:recent_signal`, owner: "startup", text: "Ledgerly raised a seed round (2026-11-20)", sourceUrl: "https://news.example/ledgerly" },
  ];
  vi.mocked(getFounderProfile).mockResolvedValue({
    founder: { fullName: "Asha Rao" }, startup: { name: "Ledgerly" }, startupFacts: sf,
    founderFacts: [{ id: "founder:x:role", owner: "founder", text: "Asha Rao is CTO at Ledgerly", sourceUrl: "https://ledgerly.example/about" }],
    match: { reasons: [{ signal: "stack", weight: 0.25, value: 1, text: "You both use Kotlin", factIds: ["a"] }] }, refs: { a: { id: "a", owner: "candidate", text: "Works with Kotlin", sourceUrl: "https://x.example" } },
  } as never);
  cookieJar.clear();
  (await cookies()).set("pw_visitor", token, {});
  return { ...d, o: o! };
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("prep brief", () => {
  it("is available only after a reply, and only to the owner of the email", async () => {
    const s = await setup("sent");
    expect((await GET(new Request("http://x"), ctx(s.o.id))).status).toBe(409);
    await t.db.update(outreach).set({ status: "replied" }).where(eq(outreach.id, s.o.id));
    const res = await GET(new Request("http://x"), ctx(s.o.id));
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.questions.length).toBeGreaterThanOrEqual(3);
    expect(b.questions.length).toBeLessThanOrEqual(5);
    for (const q of b.questions) expect(q.answeredBy.length).toBeGreaterThan(0);
    expect(b.startup.news).toHaveLength(1);
    expect(b.inCommon[0].sources).toHaveLength(1);
    await setup("replied");
    expect((await GET(new Request("http://x"), ctx(s.o.id))).status).toBe(404);
  });

  it("leaves out a question that names something no fact supports", () => {
    const facts: FactRef[] = [
      { id: "p1", owner: "proof", text: "Faster offset commits in Kafka. Cut commit time by 40%" },
      { id: "s1", owner: "startup", text: "Ledgerly: Open-source ledgers", sourceUrl: "https://ledgerly.example" },
    ];
    const out = groundedQuestions({
      raw: [
        { question: "Walk me through Faster offset commits in Kafka.", factIds: ["p1"] },
        { question: "What did you do at Google?", factIds: ["p1"] },
        { question: "What interests you about Ledgerly?", factIds: ["s1"] },
        { question: "What interests you about Ledgerly now?", factIds: ["s1", "p1"] },
      ],
      facts, known: ["Google", "Ledgerly", "Kafka"], startupName: "Ledgerly", founderName: "Asha Rao", candidateName: "Dev Mehta", answers: new Set(["p1"]),
    });
    expect(out.map((q) => q.question)).toEqual(["Walk me through Faster offset commits in Kafka.", "What interests you about Ledgerly now?"]);
  });
});
