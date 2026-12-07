import { cookieJar } from "../../helpers/session";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { schema } from "@/db/client";
import { POST as importRoute } from "@/app/api/contacts/import/route";
import { GET as listRoute } from "@/app/api/contacts/route";
import { PUT as feedbackRoute } from "@/app/api/matches/feedback/route";
import { getRankedMatches } from "@/lib/matching/service";
import { buildIntro } from "@/lib/warmpath/intro";
import { warmPaths } from "@/lib/warmpath/match";
import { parseContactsCsv } from "@/lib/warmpath/parse";
import { importContacts } from "@/lib/warmpath/service";
import { startSession } from "@/lib/session";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();
const F = { fullName: "Asha Rao", education: ["Thapar Institute of Engineering & Technology"], priorCompanies: ["Razorpay"], communities: ["YC", "GSoC"], factSources: { education: "https://s.example", prior_companies: "https://s.example", communities: "https://s.example" } };
const c = (o: object) => ({ id: "1", name: "Ravi Kumar", college: null, company: null, community: null, ...o });

describe("warm paths", () => {
  it("finds a shared value through aliases", () => {
    expect(warmPaths([c({ college: "TIET" })], F)[0]).toMatchObject({ kind: "college", shared: "Thapar Institute of Engineering & Technology" });
    expect(warmPaths([c({ community: "Google Summer of Code" })], F)[0]?.shared).toBe("GSoC");
  });
  it("does not count YC alone, or unsourced founder facts", () => {
    expect(warmPaths([c({ community: "Y Combinator" })], F)).toEqual([]);
    expect(warmPaths([c({ company: "Razorpay" })], { ...F, factSources: {} })).toEqual([]);
  });
  it("writes an intro that asks, and does not claim the contact knows the founder", () => {
    const path = warmPaths([c({ company: "Razorpay" })], F)[0]!;
    const { message, blurb } = buildIntro({ candidateName: "Dev Mehta", founderName: "Asha Rao", startupName: "Ledgerly", path });
    expect(message).toContain("Do you happen to know Asha?");
    expect(message).toContain("Razorpay");
    expect(message).not.toMatch(/you know Asha|as you know/i);
    expect(blurb).toContain("Ledgerly");
  });
});

describe("csv", () => {
  const LINKEDIN = "Notes:\n\"When exporting your connection data, some emails may be missing.\"\n\nFirst Name,Last Name,URL,Email Address,Company,Position,Connected On\nRavi,Kumar,https://l.example/r,ravi@secret.example,Razorpay,Engineer,01 Jan 2024\n,,,,,,\n";
  it("reads LinkedIn's export and keeps no email", () => {
    const { rows, skipped } = parseContactsCsv(LINKEDIN);
    expect(rows).toEqual([{ name: "Ravi Kumar", college: null, company: "Razorpay", community: null }]);
    expect(skipped).toBe(1);
    expect(JSON.stringify(rows)).not.toContain("secret");
  });
  it("accepts other header spellings and rejects big or headerless files", () => {
    expect(parseContactsCsv("Full Name,University\nA B,TIET").rows[0]).toMatchObject({ name: "A B", college: "TIET" });
    expect(() => parseContactsCsv("x,y\n1,2")).toThrow(/name column/);
    expect(() => parseContactsCsv(`name\n${"a\n".repeat(2001)}`)).toThrow(/2000/);
    expect(() => parseContactsCsv("name\n" + "a".repeat(1_000_001))).toThrow(/1 MB/);
  });
});

describe("saving, isolation and feedback", () => {
  let me: Awaited<ReturnType<typeof startSession>>;
  let seeded: Awaited<ReturnType<typeof seedBasic>>;
  beforeAll(async () => {
    cookieJar.clear();
    seeded = await seedBasic(t.db);
    me = await startSession();
    await t.db.update(schema.candidateFact).set({ candidateId: me.id }).where(eq(schema.candidateFact.candidateId, seeded.candidate.id));
  });

  it("previews without saving, then saves and skips duplicates", async () => {
    const text = "name,company\nRavi Kumar,Razorpay\nRavi Kumar,Razorpay\nMeera,Acme\n";
    expect(await importContacts(me.id, text, false)).toMatchObject({ added: 2, duplicates: 1 });
    expect((await t.db.select().from(schema.contact)).length).toBe(0);
    await importContacts(me.id, text, true);
    expect(await importContacts(me.id, text, true)).toMatchObject({ added: 0, duplicates: 3 });
    expect((await t.db.select().from(schema.contact)).length).toBe(2);
  });

  it("keeps each visitor's contacts apart, over the API", async () => {
    const mine = cookieJar.save();
    cookieJar.clear();
    await startSession();
    const body = new FormData();
    body.set("file", new File(["name\nOther Person"], "c.csv"));
    body.set("save", "true");
    expect((await importRoute(new Request("http://x", { method: "POST", body }))).status).toBe(200);
    expect((await (await listRoute()).json()).contacts.map((x: { name: string }) => x.name)).toEqual(["Other Person"]);
    cookieJar.load(mine);
    expect((await (await listRoute()).json()).contacts).toHaveLength(2);
  });

  it("keeps feedback after a recompute and can undo it", async () => {
    await getRankedMatches(me);
    const put = (feedback: string | null) => feedbackRoute(new Request("http://x", { method: "PUT", body: JSON.stringify({ founderId: seeded.founder.id, feedback }) }));
    expect((await put("down")).status).toBe(200);
    await getRankedMatches(me);
    const [row] = await t.db.select().from(schema.match).where(eq(schema.match.founderId, seeded.founder.id));
    expect(row!.feedback).toBe("down");
    await put(null);
    expect((await t.db.select().from(schema.match).where(eq(schema.match.founderId, seeded.founder.id)))[0]!.feedback).toBeNull();
    expect((await feedbackRoute(new Request("http://x", { method: "PUT", body: JSON.stringify({ founderId: "00000000-0000-4000-8000-000000000000", feedback: "up" }) }))).status).toBe(404);
  });
});
