import "../../helpers/session";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as report } from "@/app/api/emails/report/route";
import { GET as startups } from "@/app/api/startups/route";
import { POST as ownerLogin } from "@/app/api/owner/route";
import { isStale, listStartups } from "@/app/data/queries";
import * as schema from "@/db/schema";
import { cookieJar } from "../../helpers/session";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();
const FULL = "asha.rao@ledgerly.example";
const get = (url: string) => new Request(`http://localhost${url}`);

beforeAll(async () => {
  const d = await seedBasic(t.db);
  await t.db.insert(schema.startup).values({ name: "Old Co", domain: "old.example", sector: "ai", stage: "pre_seed", city: "Pune", sourceUrls: ["https://old.example/about"], lastVerifiedAt: new Date(Date.now() - 45 * 86_400_000) });
  await t.db.insert(schema.domainProfile).values({ domain: "ledgerly.example", mxHosts: ["mx.ledgerly.example"], hasMx: true, catchAll: false, port25Tested: true, checkedAt: new Date() });
  await t.db.insert(schema.emailCandidate).values({ founderId: d.founder.id, address: FULL, pattern: "{first}.{last}", smtp: "accepted", confidence: 90, class: "verified", chosen: true });
  process.env.OWNER_PASSCODE = "a-long-owner-passcode";
});

describe("GET /api/emails/report", () => {
  it("masks every address for a visitor", async () => {
    cookieJar.clear();
    const res = await report();
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toContain(FULL);
    expect(text).not.toContain("asha.rao");
    const body = JSON.parse(text);
    expect(body.rows[0]).toMatchObject({ address: "a•••@ledgerly.example", class: "verified", confidence: 90 });
    expect(body.summary.counts.verified).toBe(1);
    expect(body.summary.notTestablePercent).toBe(0);
  });

  it("shows full addresses to the owner only", async () => {
    cookieJar.clear();
    const login = await ownerLogin(new Request("http://localhost/api/owner", { method: "POST", body: JSON.stringify({ passcode: "a-long-owner-passcode" }) }));
    expect(login.status).toBe(200);
    expect((await (await report()).json()).rows[0].address).toBe(FULL);
    cookieJar.clear();
    expect(JSON.stringify(await (await report()).json())).not.toContain(FULL);
  });

  it("does not show the owner view for a wrong cookie", async () => {
    cookieJar.clear();
    const res = await ownerLogin(new Request("http://localhost/api/owner", { method: "POST", body: JSON.stringify({ passcode: "wrong-wrong-wrong" }) }));
    expect(res.status).toBe(403);
    expect(JSON.stringify(await (await report()).json())).not.toContain(FULL);
  });
});

describe("GET /api/startups", () => {
  it("filters by sector, stage and city and lists founders with sources", async () => {
    const all = await (await startups(get("/api/startups"))).json();
    expect(all.startups.map((s: { domain: string }) => s.domain).sort()).toEqual(["ledgerly.example", "old.example"]);
    const one = await (await startups(get("/api/startups?sector=fintech&stage=seed&city=bengaluru"))).json();
    expect(one.startups).toHaveLength(1);
    expect(one.startups[0].founders[0]).toMatchObject({ fullName: "Asha Rao", sourceUrls: ["https://ledgerly.example/about"] });
    expect(one.startups[0].sourceUrls).toEqual(["https://ledgerly.example/about"]);
    expect((await (await startups(get("/api/startups?sector=ai"))).json()).startups).toHaveLength(1);
    expect((await (await startups(get("/api/startups?city=Nowhere"))).json()).startups).toHaveLength(0);
  });

  it("rejects an invalid filter and never includes an address", async () => {
    expect((await startups(get("/api/startups?stage=unicorn"))).status).toBe(400);
    const text = await (await startups(get("/api/startups"))).text();
    expect(text).not.toContain("@");
  });

  it("marks startups not verified in 30 days as stale", async () => {
    const list = await listStartups({});
    expect(list.startups.find((s) => s.domain === "old.example")?.stale).toBe(true);
    expect(list.startups.find((s) => s.domain === "ledgerly.example")?.stale).toBe(true); // fixture has no verified date
    const now = new Date("2026-12-07T00:00:00Z");
    expect(isStale(new Date("2026-11-07T00:00:00Z"), now)).toBe(false);
    expect(isStale(new Date("2026-11-06T00:00:00Z"), now)).toBe(true);
    expect(isStale(null, now)).toBe(true);
  });
});
