import { cookieJar } from "../../helpers/session";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { schema } from "@/db/client";
import { GET as getMatches } from "@/app/api/matches/route";
import { POST as compute } from "@/app/api/matches/compute/route";
import { GET as getFounder } from "@/app/api/founders/[id]/route";
import { PUT as putWeights } from "@/app/api/profile/weights/route";
import { DEFAULT_WEIGHTS } from "@/lib/contracts";
import { getMatch, getRankedMatches } from "@/lib/matching/service";
import { startSession } from "@/lib/session";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();
let seeded: Awaited<ReturnType<typeof seedBasic>>;
let me: Awaited<ReturnType<typeof startSession>>;
const ADDRESS = "asha@ledgerly.example";

beforeAll(async () => {
  cookieJar.clear();
  seeded = await seedBasic(t.db);
  me = await startSession();
  await t.db.update(schema.candidateFact).set({ candidateId: me.id }).where(eq(schema.candidateFact.candidateId, seeded.candidate.id));
  await t.db.update(schema.proofItem).set({ candidateId: me.id }).where(eq(schema.proofItem.candidateId, seeded.candidate.id));
  await t.db.insert(schema.emailCandidate).values({ founderId: seeded.founder.id, address: ADDRESS, pattern: "first", confidence: 85, class: "verified", chosen: true });
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const put = (body: unknown) => putWeights(new Request("http://x/api/profile/weights", { method: "PUT", body: JSON.stringify(body) }));

describe("service", () => {
  it("ranks with reasons and the chosen email's confidence", async () => {
    const [m] = await getRankedMatches(me);
    expect(m!.founderId).toBe(seeded.founder.id);
    expect(m!.reasons.map((r) => r.signal)).toEqual(expect.arrayContaining(["alumni", "community", "company", "stack", "timing"]));
    expect((await getMatch(me, seeded.founder.id)).score).toBe(m!.score);
  });

  it("keeps feedback when it recomputes", async () => {
    await t.db.update(schema.match).set({ feedback: "up" }).where(eq(schema.match.founderId, seeded.founder.id));
    await getRankedMatches(me);
    const [row] = await t.db.select().from(schema.match).where(eq(schema.match.founderId, seeded.founder.id));
    expect(row!.feedback).toBe("up");
    expect(row!.rank).toBe(1);
    expect(row!.components.length).toBeGreaterThan(0);
  });

  it("rejects an unknown founder", async () => {
    await expect(getMatch(me, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ status: 404 });
  });
});

describe("api", () => {
  it("never puts an address in any output", async () => {
    const a = await (await getMatches()).text();
    const b = await (await compute()).text();
    const c = await (await getFounder(new Request("http://x"), ctx(seeded.founder.id))).text();
    for (const body of [a, b, c]) {
      expect(body).not.toContain(ADDRESS);
      expect(body).not.toContain("@ledgerly");
    }
    expect(JSON.parse(c).email).toEqual({ class: "verified", confidence: 85 });
  });

  it("returns 404 for a bad or unknown founder id", async () => {
    expect((await getFounder(new Request("http://x"), ctx("nope"))).status).toBe(404);
    expect((await getFounder(new Request("http://x"), ctx("00000000-0000-4000-8000-000000000000"))).status).toBe(404);
  });

  it("only shows founder facts that have a source", async () => {
    const body = await (await getFounder(new Request("http://x"), ctx(seeded.founder.id))).json();
    for (const f of [...body.founderFacts, ...body.startupFacts]) expect(f.sourceUrl).toBeTruthy();
  });

  it("saves weights, and rejects bad ones", async () => {
    expect((await put({ ...DEFAULT_WEIGHTS, stack: 0.9 })).status).toBe(200);
    const [row] = await t.db.select().from(schema.candidate).where(eq(schema.candidate.id, me.id));
    expect(row!.weights!.stack).toBe(0.9);
    expect((await put({ ...DEFAULT_WEIGHTS, stack: 2 })).status).toBe(400);
    expect((await put({ stack: 1 })).status).toBe(400);
  });

  it("needs a session", async () => {
    const saved = cookieJar.save();
    cookieJar.clear();
    expect((await getMatches()).status).toBe(401);
    expect((await put(DEFAULT_WEIGHTS)).status).toBe(401);
    cookieJar.load(saved);
  });
});
