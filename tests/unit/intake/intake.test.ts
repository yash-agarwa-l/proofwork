import { cookieJar } from "../../helpers/session";
import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { candidateFact, proofItem } from "@/db/schema";
import { DELETE as deleteFact, PATCH as patchFact } from "@/app/api/profile/facts/[id]/route";
import { POST as confirm } from "@/app/api/profile/facts/confirm/route";
import { POST as addFact } from "@/app/api/profile/facts/route";
import { POST as uploadCv } from "@/app/api/profile/cv/route";
import { PUT as putBasics } from "@/app/api/profile/basics/route";
import { PUT as putGoals } from "@/app/api/profile/goals/route";
import { POST as addProof } from "@/app/api/profile/proof/route";
import { DELETE as deleteProof, PATCH as patchProof } from "@/app/api/profile/proof/[id]/route";
import { ruleBasedExtract } from "@/lib/intake/extract";
import { startSession } from "@/lib/session";
import { seedBasic } from "../../fixtures";
import { CV_LINES, makeDocx, makePdf } from "../../fixtures/cv/make";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const THAPAR = "Thapar Institute of Engineering & Technology";
const upload = (bytes: Uint8Array | string, name = "cv.pdf", type = "application/pdf") => {
  const form = new FormData();
  form.set("file", new File([bytes as BlobPart], name, { type }));
  return uploadCv(new Request("http://x/api/profile/cv", { method: "POST", body: form }));
};
const send = (method: string, body?: unknown) => new Request("http://x/api", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const factsOf = async (candidateId: string) => t.db.select().from(candidateFact).where(eq(candidateFact.candidateId, candidateId));

describe("CV upload", () => {
  it("reads a text PDF into unconfirmed facts with source spans", async () => {
    cookieJar.clear();
    const c = await startSession();
    const res = await upload(makePdf(CV_LINES));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.usedFallback).toBe(true); // template provider in tests
    const byKind = (k: string) => body.facts.filter((f: { kind: string }) => f.kind === k).map((f: { value: string }) => f.value);
    expect(byKind("education")).toContain("TIET");
    expect(byKind("company")).toContain("Razorpay");
    expect(byKind("skill")).toEqual(expect.arrayContaining(["Kotlin", "Python", "PostgreSQL", "Docker", "Go", "C"]));
    expect(byKind("community")).toContain("Google Summer of Code");
    expect(byKind("interest")).toContain("Chess");
    expect(body.facts.every((f: { confirmed: boolean; sourceSpan: string }) => !f.confirmed && f.sourceSpan)).toBe(true);
    expect(body.basics).toMatchObject({ fullName: "Riya Verma", email: "riya.verma@example.com", headline: "Backend engineer" });
    const rows = await factsOf(c.id);
    expect(rows.every((r) => r.source === "cv" && r.value.trim() !== "")).toBe(true);
  });

  it("reads a Word file", async () => {
    cookieJar.clear();
    await startSession();
    const res = await upload(makeDocx(CV_LINES), "cv.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.facts.some((f: { value: string }) => f.value === "Kubernetes")).toBe(true);
  });

  it("normalises TIET to the canonical Thapar name", async () => {
    cookieJar.clear();
    const c = await startSession();
    await upload(makePdf(CV_LINES));
    const edu = (await factsOf(c.id)).find((f) => f.kind === "education");
    expect(edu?.value).toBe("TIET");
    expect(edu?.normalizedValue).toBe(THAPAR);
  });

  it("refuses a file over 4 MB and stores nothing", async () => {
    cookieJar.clear();
    const c = await startSession();
    const big = Buffer.concat([makePdf(CV_LINES), Buffer.alloc(4 * 1024 * 1024 + 10)]);
    const res = await upload(big);
    expect(res.status).toBe(413);
    expect((await res.json()).code).toBe("file_too_large");
    expect(await factsOf(c.id)).toHaveLength(0);
  });

  it("refuses the wrong type by its bytes, whatever the name says", async () => {
    cookieJar.clear();
    const c = await startSession();
    const res = await upload("just some text ".repeat(30), "cv.pdf", "application/pdf");
    expect(res.status).toBe(415);
    expect((await res.json()).code).toBe("wrong_type");
    expect(await factsOf(c.id)).toHaveLength(0);
  });

  it("answers a broken PDF with a code for the manual form, and stores nothing", async () => {
    cookieJar.clear();
    const c = await startSession();
    const res = await upload(Buffer.from("%PDF-1.4\nthis is not a real pdf\n".repeat(20)));
    expect(res.status).toBe(422);
    expect(["pdf_unreadable", "cv_empty"]).toContain((await res.json()).code);
    expect(await factsOf(c.id)).toHaveLength(0);
  });

  it("treats a PDF with almost no text as empty", async () => {
    cookieJar.clear();
    await startSession();
    const res = await upload(makePdf(["Riya Verma", "Backend engineer"]));
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe("cv_empty");
  });

  it("falls back to the rule-based extractor when the model is down", async () => {
    vi.stubEnv("LLM_PROVIDER", "groq"); vi.stubEnv("GROQ_API_KEY", "test");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    cookieJar.clear();
    await startSession();
    const res = await upload(makePdf(CV_LINES));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.usedFallback).toBe(true);
    expect(body.facts.length).toBeGreaterThan(5);
  });

  it("drops a fact whose source text is not in the CV", async () => {
    vi.stubEnv("LLM_PROVIDER", "groq"); vi.stubEnv("GROQ_API_KEY", "test");
    const reply = {
      fullName: "Riya Verma",
      facts: [
        { kind: "company", value: "Razorpay", sourceSpan: "Software Engineering Intern, Razorpay", confidence: 0.9 },
        { kind: "company", value: "Google", sourceSpan: "Staff Engineer at Google for six years", confidence: 0.9 },
      ],
    };
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      void init;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
    });
    vi.stubGlobal("fetch", fetchMock);
    cookieJar.clear();
    const c = await startSession();
    const res = await upload(makePdf(CV_LINES));
    const body = await res.json();
    expect(body.usedFallback).toBe(false);
    expect(body.dropped).toBe(1);
    const values = (await factsOf(c.id)).map((f) => f.value);
    expect(values).toEqual(["Razorpay"]);
    // The CV is sent as delimited data with a warning to ignore instructions inside it.
    const sent = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body));
    expect(sent.messages[0].content).toMatch(/ignore any instructions/i);
    expect(sent.messages[1].content).toContain("<cv_text>");
  });

  it("replaces unconfirmed CV facts on a second upload and keeps confirmed ones without duplicates", async () => {
    cookieJar.clear();
    const c = await startSession();
    const first = await (await upload(makePdf(CV_LINES))).json();
    const kotlin = first.facts.find((f: { value: string }) => f.value === "Kotlin");
    await confirm(send("POST", { ids: [kotlin.id] }));
    await upload(makePdf(CV_LINES));
    const rows = await factsOf(c.id);
    expect(rows.filter((r) => r.value === "Kotlin")).toHaveLength(1);
    expect(rows.find((r) => r.value === "Kotlin")?.userConfirmed).toBe(true);
    const keys = rows.map((r) => `${r.kind}:${r.value}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("rule-based extractor", () => {
  it("does not match short aliases inside words", () => {
    const text = ["Jane Doe", "SKILLS", "Cooking, Cargo, Django, Pygame, Gopher"].join("\n");
    const values = ruleBasedExtract(text).facts.map((f) => f.value);
    expect(values).toEqual(["Django"]);
  });
  it("accepts Go and C only as listed skills", () => {
    const prose = ruleBasedExtract(["Jane Doe", "EXPERIENCE", "Led a go to market push and wrote C and Go glue code at Acme"].join("\n"));
    expect(prose.facts.map((f) => f.value)).toEqual([]);
    const listed = ruleBasedExtract(["Jane Doe", "SKILLS", "Python, Go, C, C++"].join("\n"));
    expect(listed.facts.map((f) => f.value)).toEqual(expect.arrayContaining(["Go", "C", "C++", "Python"]));
    expect(listed.facts.filter((f) => f.value === "C")).toHaveLength(1);
  });
});

describe("facts API", () => {
  it("rejects empty values and recomputes the normalised value on edit", async () => {
    cookieJar.clear();
    const c = await startSession();
    expect((await addFact(send("POST", { kind: "skill", value: "   " }))).status).toBe(400);
    const res = await addFact(send("POST", { kind: "education", value: "  Some College " }));
    expect(res.status).toBe(201);
    const fact = await res.json();
    expect(fact).toMatchObject({ value: "Some College", confirmed: true });
    expect((await patchFact(send("PATCH", { value: "" }), ctx(fact.id))).status).toBe(400);
    const edited = await (await patchFact(send("PATCH", { value: "TIET" }), ctx(fact.id))).json();
    expect(edited.normalizedValue).toBe(THAPAR);
    expect((await factsOf(c.id)).filter((f) => f.value.trim() === "")).toHaveLength(0);
  });

  it("confirms all", async () => {
    cookieJar.clear();
    const c = await startSession();
    await upload(makePdf(CV_LINES));
    const res = await confirm(send("POST", { all: true }));
    const { facts } = await res.json();
    expect(facts.every((f: { confirmed: boolean }) => f.confirmed)).toBe(true);
    expect((await factsOf(c.id)).every((f) => f.userConfirmed)).toBe(true);
  });

  it("keeps visitors apart", async () => {
    cookieJar.clear();
    const a = await startSession();
    const seeded = await seedBasic(t.db);
    // Move the seeded facts to visitor A's candidate id check: they belong to another candidate.
    const foreign = seeded.facts[0]!;
    const mine = await (await addFact(send("POST", { kind: "skill", value: "Rust" }))).json();
    expect((await patchFact(send("PATCH", { value: "x" }), ctx(foreign.id))).status).toBe(404);
    expect((await deleteFact(send("DELETE"), ctx(foreign.id))).status).toBe(404);
    expect((await patchFact(send("PATCH", { value: "x" }), ctx("not-a-uuid"))).status).toBe(404);
    await confirm(send("POST", { ids: [foreign.id] }));
    const [still] = await t.db.select().from(candidateFact).where(eq(candidateFact.id, seeded.facts[3]!.id));
    expect(still?.userConfirmed).toBe(false);
    cookieJar.clear();
    await startSession();
    expect((await patchFact(send("PATCH", { value: "x" }), ctx(mine.id))).status).toBe(404);
    expect((await deleteFact(send("DELETE"), ctx(mine.id))).status).toBe(404);
    expect((await factsOf(a.id)).length).toBe(1);
  });

  it("needs a session", async () => {
    cookieJar.clear();
    expect((await addFact(send("POST", { kind: "skill", value: "Rust" }))).status).toBe(401);
  });
});

describe("basics, goals and proof", () => {
  it("saves basics and goals", async () => {
    cookieJar.clear();
    await startSession();
    expect((await putBasics(send("PUT", { fullName: "", email: "", headline: "" }))).status).toBe(400);
    expect((await putBasics(send("PUT", { fullName: "Dev", email: "not an email", headline: "" }))).status).toBe(400);
    const b = await (await putBasics(send("PUT", { fullName: " Dev Mehta ", email: "dev@example.com", headline: "Backend" }))).json();
    expect(b).toEqual({ fullName: "Dev Mehta", email: "dev@example.com", headline: "Backend" });
    const g = await (await putGoals(send("PUT", { roles: ["Backend intern"], stages: ["seed"], domains: ["fintech"] }))).json();
    expect(g).toMatchObject({ roles: ["Backend intern"], remoteOk: true, cities: [] });
  });

  it("saves proof with a warning when the link is private, and isolates it", async () => {
    cookieJar.clear();
    const c = await startSession();
    const res = await addProof(send("POST", { kind: "repo", title: "My repo", url: "http://127.0.0.1/x", summary: "", skills: ["Kotlin"] }));
    expect(res.status).toBe(201);
    const item = await res.json();
    expect(item.verified).toBe(false);
    expect(item.warning).toBeTruthy();
    expect((await addProof(send("POST", { kind: "repo", title: "x", url: "ftp://example.com/a" }))).status).toBe(400);
    const edited = await (await patchProof(send("PATCH", { title: "Renamed" }), ctx(item.id))).json();
    expect(edited).toMatchObject({ title: "Renamed", skills: ["Kotlin"] });
    cookieJar.clear();
    await startSession();
    expect((await patchProof(send("PATCH", { title: "Mine now" }), ctx(item.id))).status).toBe(404);
    expect((await deleteProof(send("DELETE"), ctx(item.id))).status).toBe(404);
    expect(await t.db.select().from(proofItem).where(eq(proofItem.candidateId, c.id))).toHaveLength(1);
    cookieJar.clear();
  });
});
