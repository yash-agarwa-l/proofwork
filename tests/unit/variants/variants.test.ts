import { cookieJar } from "../../helpers/session";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { candidate, founderNote, startup } from "@/db/schema";
import { DELETE, POST } from "@/app/api/founders/[id]/notes/route";
import { buildComposeInput } from "@/lib/compose/input";
import { templateEmail } from "@/lib/compose/template";
import { buildVariant, linkedin, x } from "@/lib/variants";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

vi.mock("@/lib/emailfinder/service", () => ({ getChosenEmail: vi.fn(async () => null) }));
vi.mock("@/lib/matching/service", () => ({ getMatch: vi.fn() }));

const t = setupTestDb();
const s = (text: string, kind: "greeting" | "body" | "ask" | "signoff" | "opinion", factIds: string[] = []) => ({ text, kind, factIds });
const sentences = [
  s("Hi Asha,", "greeting"), s("We both studied at Thapar.", "body", ["a", "b"]), s("I also work with Kotlin, which I saw Ledgerly uses.", "body", ["c"]),
  s("Would you be open to a 15 minute call?", "ask"), s("Thanks,", "signoff"),
];

describe("variants", () => {
  it("keeps whole sentences within the limit and adds the link when it fits", () => {
    const v = buildVariant({ sentences, grounding: [], proofUrl: "https://p.example/p/abc" }, "linkedin");
    expect(v.available && v.length <= 300 && v.text.includes("https://p.example/p/abc")).toBe(true);
    if (v.available) for (const sent of sentences.filter((q) => q.kind !== "signoff")) expect(v.text).toContain(sent.text);
  });
  it("drops the weakest body sentence rather than cutting one in half", () => {
    const long = [...sentences.slice(0, 2), s("Z".repeat(10) + " " + "word ".repeat(70).trim() + ".", "body", ["c"]), ...sentences.slice(3)];
    const v = buildVariant({ sentences: long, grounding: [], proofUrl: null }, "linkedin");
    expect(v.available && v.length <= 300 && v.text.includes("We both studied at Thapar.") && !v.text.includes("word word")).toBe(true);
  });
  it("is not available while a sentence is flagged or unsourced", () => {
    const flagged = buildVariant({ sentences, grounding: [{ sentenceIndex: 1, unknownEntities: ["X"], unknownNumbers: [], unsourced: false }], proofUrl: null }, "x");
    expect(flagged.available).toBe(false);
    const unsourced = buildVariant({ sentences: [...sentences.slice(0, 1), s("Free claim.", "body"), ...sentences.slice(3)], grounding: [], proofUrl: null }, "x");
    expect(unsourced.available).toBe(false);
  });
  it("only builds profile links from safe values", () => {
    expect(x("@asha_r")).toBe("https://x.com/asha_r");
    expect(x("a b/../")).toBeNull();
    expect(linkedin("javascript:alert(1)")).toBeNull();
    expect(linkedin("https://www.linkedin.com/in/asha")).toBeTruthy();
  });
});

describe("founder notes", () => {
  let n = 0;
  async function setup() {
    const token = `note-tok-${++n}`;
    await t.db.delete(startup);
    await t.db.delete(candidate);
    const d = await seedBasic(t.db, createHash("sha256").update(token).digest("hex"));
    cookieJar.clear();
    (await cookies()).set("pw_visitor", token, {});
    return d;
  }
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
  const post = (id: string, body: unknown) => POST(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), ctx(id));
  beforeEach(() => cookieJar.clear());

  it("stores a note for the visitor, refuses non-http links and long text, and isolates visitors", async () => {
    const d = await setup();
    expect((await post(d.founder.id, { text: "We ship small and often.", url: "javascript:alert(1)" })).status).toBe(400);
    expect((await post(d.founder.id, { text: "x".repeat(601), url: "https://a.example/p" })).status).toBe(400);
    const ok = await post(d.founder.id, { text: "We ship small and often.", url: "https://a.example/p" });
    expect(ok.status).toBe(201);
    const { id } = await ok.json();
    // Another visitor cannot remove it.
    cookieJar.clear();
    await t.db.insert(candidate).values({ sessionHash: createHash("sha256").update("other").digest("hex") });
    (await cookies()).set("pw_visitor", "other", {});
    const del = (noteId: string) => DELETE(new Request("http://x", { method: "DELETE", body: JSON.stringify({ noteId }) }), ctx(d.founder.id));
    expect((await del(id)).status).toBe(404);
    expect(await t.db.select().from(founderNote).where(eq(founderNote.id, id))).toHaveLength(1);
  });

  it("gives the template one exact quote of at most 12 words, cited to the note", async () => {
    const d = await setup();
    const note = (await t.db.insert(founderNote).values({
      candidateId: d.candidate.id, founderId: d.founder.id, url: "https://a.example/p",
      text: "We ship small changes every day because feedback beats planning in any early team.",
    }).returning())[0]!;
    const input = buildComposeInput({ mode: "advice", facts: d.facts, proofItems: d.proof, founder: d.founder, startup: d.startup, reasons: [], notes: [note] });
    const email = templateEmail(input, { founderFirstName: "Asha", founderName: d.founder.fullName, startupName: d.startup.name, candidateName: "Dev Mehta" });
    const line = email.sentences.find((q) => q.factIds.some((f) => f === `note:${note.id}`));
    expect(line?.text).toBe('I read what you wrote: "We ship small changes every day because feedback beats planning in any…".');
  });
});
