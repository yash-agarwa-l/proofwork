import { describe, expect, it } from "vitest";
import type { Sentence } from "@/lib/contracts";
import { lintDraft } from "@/lib/lint";

const base: Sentence[] = [
  { text: "Hi Asha,", kind: "greeting", factIds: [] },
  { text: "I studied at TIET.", kind: "body", factIds: ["a"] },
  { text: "Would you have 15 minutes to talk about Ledgerly?", kind: "ask", factIds: [] },
  { text: "Thanks,", kind: "signoff", factIds: [] },
];
const lint = (over: Partial<Parameters<typeof lintDraft>[0]> = {}) =>
  lintDraft({ subject: "A note about Ledgerly", sentences: base, founderFirstName: "Asha", startupName: "Ledgerly", ...over });
const rules = (r: ReturnType<typeof lint>) => r.errors.map((e) => e.rule);

describe("lintDraft", () => {
  it("passes a clean draft", () => expect(lint()).toEqual({ errors: [], warnings: [] }));
  it("blocks a body over 120 words and a subject over 60 characters", () => {
    const long = { text: Array(121).fill("word").join(" "), kind: "body" as const, factIds: ["a"] };
    expect(rules(lint({ sentences: [...base, long] }))).toContain("body_length");
    expect(rules(lint({ subject: "x".repeat(61) }))).toContain("subject_length");
    expect(rules(lint({ subject: "x".repeat(60) }))).not.toContain("subject_length");
  });
  it("checks the founder's first name and the startup name, spelled exactly", () => {
    expect(rules(lint({ founderFirstName: "Ashaa" }))).toContain("founder_name");
    expect(lint({ sentences: base.map((s) => ({ ...s, text: s.text.replace("Asha", "asha") })) }).errors.find((e) => e.rule === "founder_name")?.message).toMatch(/Spell/);
    expect(rules(lint({ startupName: "LedgerLY" }))).toContain("startup_name");
  });
  it("needs exactly one ask", () => {
    expect(rules(lint({ sentences: base.filter((s) => s.kind !== "ask") }))).toContain("one_ask");
    expect(rules(lint({ sentences: [...base, base[2]!] }))).toContain("one_ask");
  });
  it("allows one exclamation mark, not two, and at most two links", () => {
    expect(rules(lint({ sentences: [...base, { text: "Great!", kind: "body", factIds: ["a"] }] }))).not.toContain("exclamation");
    expect(rules(lint({ sentences: [...base, { text: "Great! Wow!", kind: "body", factIds: ["a"] }] }))).toContain("exclamation");
    expect(rules(lint({ body: "https://a.example https://b.example https://c.example" }))).toContain("links");
    expect(rules(lint({ body: "https://a.example https://b.example" }))).not.toContain("links");
  });
  it("matches banned phrases on word boundaries, in any case, with curly quotes", () => {
    const withText = (text: string) => lint({ sentences: [...base, { text, kind: "body", factIds: ["a"] }] });
    expect(withText("I hope this finds you well.").errors.length).toBe(1);
    expect(withText("Hope This Finds You Well.").errors.map((e) => e.rule)).toEqual(["banned_phrase"]);
    expect(withText("I’m writing to you.").errors.map((e) => e.rule)).toEqual(["banned_phrase"]);
    expect(withText("Kindly reply.").errors.length).toBe(1);
    expect(withText("I am a ninja.").errors.length).toBe(1);
    expect(withText("Ninjas and kindlyness are fine.").errors.length).toBe(0);
    expect(withText("I am passionate about it.").warnings.length).toBe(1);
    expect(withText("I am passionate about it.").errors.length).toBe(0);
  });
  it("blocks mentions of attachments", () => {
    expect(rules(lint({ sentences: [...base, { text: "My CV is attached.", kind: "body", factIds: ["a"] }] }))).toContain("attachment");
  });
});
