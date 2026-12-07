import { expect, it } from "vitest";
import type { Sentence } from "@/lib/contracts";
import { checkGrounding } from "@/lib/grounding/check";

const facts = [
  { id: "a", owner: "startup" as const, text: "Tiffin Loop raised $3 million and delivers 50,000 meals" },
  { id: "b", owner: "startup" as const, text: "Tiffin Loop raised 4 crore" },
];
const flagged = (text: string, kind: Sentence["kind"] = "body", factIds = ["a"]) =>
  checkGrounding({ sentences: [{ text, kind, factIds }], facts, knownEntities: ["Tiffin Loop"] }).flatMap((r) => r.unknownNumbers);

it("does not let a sum of money support a count, or a count support a sum", () => {
  expect(flagged("You deliver 3 million meals.")).toEqual(["3 million"]);
  expect(flagged("You earn ₹50,000 a day.", "body", ["a"])).not.toEqual([]);
  expect(flagged("You raised 3 million.")).toEqual([]);
  expect(flagged("You raised ₹4 crore.", "body", ["b"])).toEqual([]);
});

it("reads numbers written with special hyphens and spaces", () => {
  expect(flagged("Could we have a 15\u2011minute call?", "ask", [])).toEqual([]);
  expect(flagged("You deliver 60\u202f000 meals.")).not.toEqual([]);
});

it("lets an ask count its own questions, and nothing else", () => {
  expect(flagged("Could I ask three questions about your first kitchen?", "ask", [])).toEqual([]);
  expect(flagged("Could we talk about your three kitchens?", "ask", [])).toEqual(["three"]);
  expect(flagged("Could I ask 40 questions?", "ask", [])).toEqual(["40"]);
  expect(flagged("I was your first customer.", "body")).toEqual(["first"]);
});

it("checks each part of a joined name", () => {
  const stack = [{ id: "s", owner: "candidate" as const, text: "Works with Go, Python" }];
  const names = (text: string) => checkGrounding({ sentences: [{ text, kind: "body", factIds: ["s"] }], facts: stack, knownEntities: ["Go", "Python", "Rust"] }).flatMap((r) => r.unknownEntities);
  expect(names("I did a Go-Python rewrite.")).toEqual([]);
  expect(names("I did a Go-Rust rewrite.")).not.toEqual([]);
});
