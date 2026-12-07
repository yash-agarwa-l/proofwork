import { describe, expect, it } from "vitest";
import type { MatchReason, OutreachMode } from "@/lib/contracts";
import { buildComposeInput, allFacts } from "@/lib/compose/input";
import { renderBody } from "@/lib/compose/render";
import { templateEmail } from "@/lib/compose/template";
import { candidateFactId, founderFactId, proofFactId, startupFactId } from "@/lib/facts";
import { checkGrounding } from "@/lib/grounding/check";
import { lintDraft, wordCount } from "@/lib/lint";
import { FOUNDER, STARTUP } from "../../fixtures";

const date = new Date("2026-01-01");
const cfact = (id: string, kind: "education" | "skill" | "company" | "community" | "interest", value: string, normalizedValue = value) =>
  ({ id, candidateId: "c", kind, value, normalizedValue, source: "cv" as const, sourceSpan: null, sourceUrl: null, confidence: 1, userConfirmed: true, createdAt: date });
const proofRow = (id: string, title: string, over = {}) =>
  ({ id, candidateId: "c", kind: "pr" as const, title, url: "https://github.example/x", summary: "", skills: ["Kotlin"], metric: null, targetRepo: "apache/kafka", verified: true, createdAt: date, ...over });
const startup = { id: "s1", ...STARTUP, recentSignalDate: STARTUP.recentSignalDate, description: null, website: null, teamSizeBand: null, foundedYear: 2023, githubOrg: null, whyIWant: null, lastVerifiedAt: null, embedding: null, stage: STARTUP.stage, remoteOk: true, careersUrl: null, careersLive: null } as never;
const founder = { id: "f1", ...FOUNDER, startupId: "s1", linkedinUrl: null, xHandle: null, bio: null, publicWritingUrl: null } as never;

const facts = [cfact("a", "education", "TIET", "Thapar Institute of Engineering & Technology"), cfact("b", "skill", "Kotlin"), cfact("c", "community", "GSoC"), cfact("d", "company", "Razorpay")];
const reasons: MatchReason[] = [
  { signal: "alumni", weight: 0.2, value: 1, text: "Same college", factIds: [candidateFactId("a"), founderFactId("f1", "education", 0)] },
  { signal: "stack", weight: 0.25, value: 1, text: "Kotlin", factIds: [candidateFactId("b"), startupFactId("s1", "tech_tags", 0)] },
  { signal: "community", weight: 0.15, value: 1, text: "GSoC", factIds: [candidateFactId("c"), founderFactId("f1", "communities", 0)] },
  { signal: "company", weight: 0.15, value: 1, text: "Razorpay", factIds: [candidateFactId("d"), founderFactId("f1", "prior_companies", 0)] },
  { signal: "ossDependency", weight: 0.1, value: 1, text: "Kafka", factIds: [startupFactId("s1", "oss_dependencies", 0), proofFactId("p1")] },
  { signal: "sector", weight: 0.1, value: 1, text: "fintech", factIds: [startupFactId("s1", "sector")] },
  { signal: "timing", weight: 0.05, value: 1, text: "news", factIds: [startupFactId("s1", "recent_signal")] },
];

type Case = { name: string; facts?: typeof facts; proofs?: ReturnType<typeof proofRow>[]; reasons?: MatchReason[]; founder?: object; startup?: object; candidateName?: string };
const cases: Case[] = [
  { name: "full", proofs: [proofRow("p1", "Faster offset commits in Kafka", { summary: "Cut commit time by 40%", metric: "40% faster commits" })], reasons },
  { name: "no reasons", proofs: [proofRow("p1", "Faster offset commits in Kafka")], reasons: [] },
  { name: "no proof", reasons },
  { name: "single-name founder", proofs: [proofRow("p1", "Parser")], reasons, founder: { fullName: "Madonna", firstName: "Madonna", lastName: null } },
  { name: "very long proof title", proofs: [proofRow("p1", `Rewrote the entire ${"distributed consensus ".repeat(12)}layer! with 99% fewer bugs`)], reasons },
  { name: "sparse: no facts, no reasons, no proof, no sources", facts: [], reasons: [], founder: { factSources: {}, education: [], priorCompanies: [], communities: [] }, startup: { factSources: {}, oneLiner: null, sector: null, stage: null, city: null, techTags: [], ossDependencies: [], recentSignal: null, recentSignalUrl: null } },
  { name: "long startup name", proofs: [proofRow("p1", "Parser")], reasons, startup: { name: "Acme Robotics & Automation Laboratories Private Limited" } },
  { name: "quote and exclamation in title", proofs: [proofRow("p1", 'My "best" work! Wow!')], reasons },
  { name: "reasons citing missing facts", proofs: [proofRow("p1", "Parser")], reasons: [{ signal: "alumni", weight: 1, value: 1, text: "x", factIds: ["candidate:missing"] }] },
];

describe("template email", () => {
  for (const c of cases) {
    for (const mode of ["advice", "apply", "build", "referral"] as OutreachMode[]) {
      it(`passes grounding and lint: ${c.name}, ${mode}`, () => {
        const f = { ...(founder as object), ...c.founder } as never as typeof FOUNDER & { id: string };
        const s = { ...(startup as object), ...c.startup } as never as typeof STARTUP & { id: string };
        const input = buildComposeInput({ mode, facts: (c.facts ?? facts) as never, proofItems: (c.proofs ?? []) as never, founder: f as never, startup: s as never, reasons: c.reasons ?? [] });
        const ctx = { founderFirstName: f.firstName, founderName: f.fullName, startupName: s.name, candidateName: c.candidateName ?? "Dev Mehta" };
        const email = templateEmail(input, ctx);
        const kinds = email.sentences.map((x) => x.kind);
        expect(kinds[0]).toBe("greeting");
        expect(kinds.at(-1)).toBe("signoff");
        expect(kinds.filter((k) => k === "ask")).toHaveLength(1);
        expect(kinds).not.toContain("opinion");
        expect(new Set(email.subjectOptions).size).toBe(3);
        email.subjectOptions.forEach((x) => expect(x.length).toBeLessThanOrEqual(60));
        expect(checkGrounding({ sentences: email.sentences, facts: allFacts(input), knownEntities: [s.name, f.fullName, "Razorpay", "Google"], context: ctx })).toEqual([]);
        const body = renderBody(email.sentences, { candidateName: ctx.candidateName, proofUrl: "https://proof.example/p/abc" });
        const lint = lintDraft({ subject: email.subjectOptions[0], sentences: email.sentences, body, founderFirstName: f.firstName, startupName: s.name });
        expect(lint.errors).toEqual([]);
        expect(wordCount(email.sentences.map((x) => x.text).join(" "))).toBeLessThanOrEqual(120);
        expect(email.sentences.every((x) => !/https?:\/\//.test(x.text))).toBe(true);
      });
    }
  }
  it("is deterministic and uses at most the top two reasons and the top proof item", () => {
    const input = buildComposeInput({ mode: "advice", facts: facts as never, proofItems: [proofRow("p1", "Faster offset commits in Kafka")] as never, founder, startup, reasons });
    const ctx = { founderFirstName: "Asha", founderName: "Asha Rao", startupName: "Ledgerly", candidateName: "Dev Mehta", proofTitles: { [proofFactId("p1")]: "Faster offset commits in Kafka" } };
    const a = templateEmail(input, ctx);
    expect(templateEmail(input, ctx)).toEqual(a);
    const body = a.sentences.filter((s) => s.kind === "body");
    expect(body).toHaveLength(3);
    expect(body.map((s) => s.text).join(" ")).toContain("Thapar Institute of Engineering & Technology");
    expect(body[2]!.factIds).toEqual([proofFactId("p1")]);
  });
});

describe("renderBody", () => {
  it("adds the link, the name and the opt-out line after the sentences", () => {
    const text = renderBody([
      { text: "Hi Asha,", kind: "greeting", factIds: [] }, { text: "Fact.", kind: "body", factIds: ["x"] },
      { text: "Ask?", kind: "ask", factIds: [] }, { text: "Thanks,", kind: "signoff", factIds: [] },
    ], { candidateName: "Dev Mehta", proofUrl: "https://p.example/p/1" });
    expect(text).toBe("Hi Asha,\n\nFact.\n\nAsk?\n\nThe work I mean, with links: https://p.example/p/1\n\nThanks,\nDev Mehta\n\nIf this isn't useful, just reply 'no' and I won't follow up.");
  });
});
