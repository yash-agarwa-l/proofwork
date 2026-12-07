import { describe, expect, it } from "vitest";
import { blockingProblems, classMeaning, needsConfirmation, safeHref, sendLabel, sentenceState, writerLabel } from "@/app/review/[id]/logic";

const draft = {
  sentences: [
    { text: "Hi Asha,", kind: "greeting" as const, factIds: [] },
    { text: "Congrats on your Series A.", kind: "body" as const, factIds: ["f1"] },
    { text: "I like Kotlin.", kind: "body" as const, factIds: [] },
    { text: "I think this is neat.", kind: "opinion" as const, factIds: [] },
    { text: "We share a college.", kind: "body" as const, factIds: ["f1"] },
  ],
  grounding: [{ sentenceIndex: 1, unknownEntities: ["Series A"], unknownNumbers: ["40%"], unsourced: false }],
  lint: { errors: [{ rule: "x", message: "Too long." }], warnings: [{ rule: "y", message: "Soft." }] },
};

describe("review logic", () => {
  it("explains a flagged sentence in plain words", () => {
    const st = sentenceState(draft, 1);
    expect(st).toMatchObject({ type: "flagged" });
    expect((st as { reason: string }).reason).toContain('"Series A" is not in any fact this sentence cites.');
    expect((st as { reason: string }).reason).toContain("40%");
  });
  it("flags a body sentence with no facts, and leaves a greeting and an opinion alone", () => {
    expect(sentenceState(draft, 2).type).toBe("flagged");
    expect(sentenceState(draft, 0).type).toBe("plain");
    expect(sentenceState(draft, 3).type).toBe("opinion");
    expect(sentenceState(draft, 4)).toEqual({ type: "sourced", count: 1 });
  });
  it("lists blocking problems, lint errors first and not warnings", () => {
    const p = blockingProblems(draft);
    expect(p[0]).toBe("Too long.");
    expect(p.some((x) => x.includes("Soft."))).toBe(false);
    expect(p).toHaveLength(3);
    expect(blockingProblems({ ...draft, sentences: [draft.sentences[4]!], grounding: [], lint: { errors: [], warnings: [] } })).toEqual([]);
  });
  it("needs confirmation for risky, guess, catch-all and no address", () => {
    const ok = { emailClass: "verified" as const, catchAll: false, toAddress: "a•••@x.com" };
    expect(needsConfirmation(ok)).toBeNull();
    expect(needsConfirmation({ ...ok, emailClass: "risky" })).toBeTruthy();
    expect(needsConfirmation({ ...ok, emailClass: "guess" })).toBeTruthy();
    expect(needsConfirmation({ ...ok, catchAll: true })).toBeTruthy();
    expect(needsConfirmation({ ...ok, catchAll: null })).toBeTruthy();
    expect(needsConfirmation({ ...ok, toAddress: null })).toBeTruthy();
  });
  it("labels the send button by what really happens", () => {
    expect(sendLabel({ demo: true, transport: "gmail" })).toBe("Send demo email");
    expect(sendLabel({ demo: true, transport: "simulated" })).toBe("Simulate send");
    expect(sendLabel({ demo: false, transport: "gmail" })).toBe("Send email");
  });
  it("only links to http and https", () => {
    expect(safeHref("https://a.example/x")).toBe("https://a.example/x");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("data:text/html,x")).toBeNull();
    expect(safeHref(undefined)).toBeNull();
  });
  it("describes the writer and the class", () => {
    expect(writerLabel("template")).toBe("Written from a template");
    expect(writerLabel("groq")).toBe("Written by groq");
    expect(classMeaning("verified", true, true)).toContain("accepts every address");
    expect(classMeaning(null, null, false)).toContain("No address");
  });
});

describe("send blockers", () => {
  it("points each sentence problem at its sentence and adds address and sign-in reasons", async () => {
    const { sendBlockers } = await import("@/app/review/[id]/logic");
    const b = sendBlockers({ ...draft, emailClass: "invalid" }, { demo: false, transport: "gmail" }, false);
    expect(b.find((x) => x.sentence === 2)?.text).toContain("Sentence 3:");
    expect(b[0]).toEqual({ text: "Too long." });
    expect(b.map((x) => x.text)).toEqual(expect.arrayContaining(["This address does not work, so the email cannot be sent.", "Real sends need the owner to be signed in."]));
    expect(sendBlockers({ ...draft, sentences: draft.sentences.slice(0, 1), grounding: [], lint: { errors: [], warnings: [] }, emailClass: "verified" }, { demo: true, transport: "simulated" }, false)).toEqual([]);
  });
});
