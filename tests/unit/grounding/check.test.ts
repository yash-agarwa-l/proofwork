import { describe, expect, it } from "vitest";
import type { FactRef, Sentence } from "@/lib/contracts";
import { checkGrounding } from "@/lib/grounding/check";
import { extractNumbers } from "@/lib/grounding/numbers";

const facts: FactRef[] = [
  { id: "startup:1:stage", owner: "startup", text: "Ledgerly is at Seed stage" },
  { id: "startup:1:signal", owner: "startup", text: "Ledgerly raised a seed round (2026-11-20)" },
  { id: "startup:1:tech", owner: "startup", text: "Ledgerly uses Kotlin" },
  { id: "founder:1:name", owner: "founder", text: "Asha Rao is a founder of Ledgerly" },
  { id: "founder:1:prior", owner: "founder", text: "Asha Rao worked at Razorpay" },
  { id: "proof:1", owner: "proof", text: "Faster offset commits in Kafka. Cut commit time by 40%. Repository: apache/kafka. Uses Kotlin, Java" },
  { id: "candidate:1", owner: "candidate", text: "Studied at TIET (Thapar Institute of Engineering & Technology)" },
  { id: "candidate:2", owner: "candidate", text: "Worked at Google for 3 years, from 2021" },
];
const known = ["Ledgerly", "Asha Rao", "Razorpay", "Google", "Stripe", "Thapar Institute of Engineering & Technology", "TIET", "Sequoia"];
const check = (...sentences: Sentence[]) => checkGrounding({ sentences, facts, knownEntities: known });
const body = (text: string, ...factIds: string[]): Sentence => ({ text, kind: "body", factIds });
const flagged = (r: ReturnType<typeof check>) => r.map((x) => x.sentenceIndex);

describe("clean drafts", () => {
  it("has no flags for supported sentences of every kind", () => {
    const r = check(
      { text: "Hi Asha,", kind: "greeting", factIds: [] },
      body("I saw that Ledgerly raised a seed round.", "startup:1:signal"),
      body("Cutting commit time by 40% in Kafka was my best work.", "proof:1"),
      body("We both have Razorpay in our history, and I studied at TIET.", "founder:1:prior", "candidate:1"),
      { text: "Would you have 15 minutes to talk about Ledgerly?", kind: "ask", factIds: [] },
      { text: "Thanks for your time,", kind: "signoff", factIds: [] },
    );
    expect(r).toEqual([]);
  });
  it("accepts equivalent spellings of names, numbers and stages", () => {
    expect(check(body("I studied at Thapar Institute of Engineering and Technology.", "candidate:1"))).toEqual([]);
    expect(check(body("I studied at TIET.", "candidate:1"))).toEqual([]);
    expect(check(body("Commit time went down by forty percent.", "proof:1"))).toEqual([]);
    expect(check(body("I spent three years at Google since 2021.", "candidate:2"))).toEqual([]);
    expect(check(body("Ledgerly is a SEED stage company.", "startup:1:stage"))).toEqual([]);
    expect(check(body("It raised a seed-round recently.", "startup:1:signal"))).toEqual([]);
  });
});

describe("funding claims", () => {
  it("flags an invented Series A for a seed startup, in any letter case", () => {
    for (const t of ["Congratulations on your Series A.", "I loved your series a news.", "Since you closed the Series-B, you must hire.", "After the SERIES  C"]) {
      const r = check(body(t, "startup:1:stage"));
      expect(r[0]?.unknownEntities.length, t).toBeGreaterThan(0);
    }
    expect(check(body("Your Series A is exciting.", "startup:1:stage"))[0]!.unknownEntities).toContain("Series A");
  });
  it("flags pre-seed, unicorn and YC batches the facts do not state", () => {
    expect(flagged(check(body("As a pre-seed team you move fast.", "startup:1:stage")))).toEqual([0]);
    expect(flagged(check(body("A future unicorn like Ledgerly.", "startup:1:stage")))).toEqual([0]);
    expect(flagged(check(body("Ledgerly is YC W24.", "startup:1:stage")))).toEqual([0]);
    expect(flagged(check(body("Ledgerly is yc w24.", "startup:1:stage")))).toEqual([0]);
  });
  it("accepts a stage the cited fact states, and still needs the citation", () => {
    expect(check(body("Ledgerly is at the seed stage.", "startup:1:stage"))).toEqual([]);
    expect(flagged(check(body("Ledgerly is at the seed stage.", "founder:1:name")))).toEqual([0]);
  });
});

describe("numbers", () => {
  it("flags 40% when no cited fact has it", () => {
    const r = check(body("I cut latency by 40%.", "candidate:1"));
    expect(r[0]!.unknownNumbers).toEqual(["40%"]);
  });
  it("does not match a number that is a substring of another", () => {
    const r = check(body("I cut commit time by 140%.", "proof:1"));
    expect(r[0]!.unknownNumbers).toEqual(["140%"]);
    expect(flagged(check(body("It took 4 years.", "candidate:2")))).toEqual([0]);
    expect(flagged(check(body("I was there since 202.", "candidate:2")))).toEqual([0]);
  });
  it("treats a percentage as different from a plain count", () => {
    expect(flagged(check(body("I wrote 40 commits.", "proof:1")))).toEqual([0]);
  });
  it("finds currency, suffixes, separators, ordinals, years and number words", () => {
    const cases: Record<string, string> = {
      "I raised ₹5 lakh for it.": "5 lakh", "We have 2,50,000 users.": "2,50,000", "It has 500k users.": "500k", "A $3M grant.": "$3M",
      "She was the 3rd hire.": "3rd", "Founded in 1999.": "1999", "I have two years of experience.": "two", "Up forty percent.": "forty percent",
      "Revenue is 1.5 crore.": "1.5 crore", "I did this twenty five times.": "twenty five", "It was my first job.": "first", "A 10x speedup.": "10x",
    };
    for (const [text, shown] of Object.entries(cases)) {
      const r = check(body(text, "founder:1:name"));
      expect(r[0]?.unknownNumbers.join("|"), text).toContain(shown);
    }
  });
  it("matches equivalent forms across the sentence and the fact", () => {
    expect(extractNumbers("40%")[0]!.key).toBe(extractNumbers("forty percent")[0]!.key);
    expect(extractNumbers("500k")[0]!.key).toBe(extractNumbers("500,000")[0]!.key);
    expect(extractNumbers("5 lakh")[0]!.key).toBe(extractNumbers("500,000")[0]!.key);
    expect(extractNumbers("40")[0]!.key).not.toBe(extractNumbers("140")[0]!.key);
  });
  it("ignores digits inside names such as S3 and version strings", () => {
    expect(extractNumbers("I use S3 and EC2 and v2.1")).toEqual([]);
  });
  it("lets the ask use 10, 15, 20 or 30 minutes and nothing else", () => {
    const ask = (text: string): Sentence => ({ text, kind: "ask", factIds: [] });
    for (const t of ["Do you have 15 minutes?", "Could we talk for fifteen minutes?", "Would a 20-minute call work?", "Do you have 10 mins?", "A 30 minute chat?"]) {
      expect(check(ask(t)), t).toEqual([]);
    }
    expect(flagged(check(ask("Do you have 45 minutes?")))).toEqual([0]);
    expect(flagged(check(ask("Do you have 15 hours?")))).toEqual([0]);
    expect(flagged(check(body("I would value 15 minutes.", "candidate:1")))).toEqual([0]);
  });
});

describe("entities", () => {
  it("flags a known name that the cited facts do not contain", () => {
    expect(check(body("I worked at Stripe before.", "candidate:1"))[0]!.unknownEntities).toContain("Stripe");
    expect(flagged(check(body("Sequoia backs Ledgerly.", "startup:1:stage")))).toEqual([0]);
  });
  it("flags a name that is cited by a different fact than the one on the sentence", () => {
    expect(flagged(check(body("We both worked at Razorpay.", "candidate:1")))).toEqual([0]);
  });
  it("flags unknown capitalised names and phrases, not only known ones", () => {
    expect(check(body("I loved your talk at Zorbo Summit.", "founder:1:name"))[0]!.unknownEntities.join(" ")).toContain("Zorbo Summit");
    expect(flagged(check(body("We both know Priya.", "founder:1:name")))).toEqual([0]);
    expect(flagged(check(body("I like Docker a lot.", "founder:1:name")))).toEqual([0]);
  });
  it("matches known names on word boundaries and in any case", () => {
    expect(flagged(check(body("i worked at stripe.", "candidate:1")))).toEqual([0]);
    expect(check(body("Stripes are nice and my google doc is fine.", "candidate:1")).map((r) => r.unknownEntities)).toEqual([["Google"]]);
  });
  it("runs on every kind: ask, opinion, greeting and sign-off", () => {
    const r = check(
      { text: "Hi Priya,", kind: "greeting", factIds: [] },
      { text: "I think Stripe did this well.", kind: "opinion", factIds: [] },
      { text: "Could we talk for 15 minutes about Stripe?", kind: "ask", factIds: [] },
      { text: "Thanks, from the team at Google", kind: "signoff", factIds: [] },
    );
    expect(flagged(r)).toEqual([0, 1, 2, 3]);
  });
  it("lets the greeting name the founder, the ask name the startup and founder, and the sign-off name the candidate", () => {
    const r = checkGrounding({
      sentences: [
        { text: "Hi Asha,", kind: "greeting", factIds: [] },
        { text: "Would you have 15 minutes for me to ask Asha Rao about Ledgerly?", kind: "ask", factIds: [] },
        { text: "Thanks, Dev", kind: "signoff", factIds: [] },
      ],
      facts, knownEntities: known, context: { candidateName: "Dev Mehta" },
    });
    expect(r).toEqual([]);
  });
  it("does not let a body sentence name the founder without a source", () => {
    expect(flagged(check(body("Asha Rao is great.", "candidate:1")))).toEqual([0]);
  });
  it("does not treat I, salutations or the first word as names", () => {
    expect(check(body("Thanks. I'm building things. Honestly, it works.", "candidate:1"))).toEqual([]);
  });
});

describe("sources", () => {
  it("flags a body sentence with no fact ids", () => {
    expect(check(body("I like databases."))).toEqual([{ sentenceIndex: 0, unknownEntities: [], unknownNumbers: [], unsourced: true }]);
  });
  it("flags a fake fact id, even next to a real one", () => {
    expect(check(body("I studied at TIET.", "nope:1"))[0]!.unsourced).toBe(true);
    expect(check(body("I studied at TIET.", "candidate:1", "nope:1"))[0]!.unsourced).toBe(true);
  });
  it("does not need sources for greeting, ask and sign-off", () => {
    expect(check({ text: "Hi Asha,", kind: "greeting", factIds: [] }, { text: "Thanks,", kind: "signoff", factIds: [] })).toEqual([]);
  });
  it("lists only sentences with a problem, by index", () => {
    const r = check(body("I studied at TIET.", "candidate:1"), body("Series A!", "candidate:1"), body("I studied at TIET.", "candidate:1"));
    expect(flagged(r)).toEqual([1]);
  });
});

describe("further cases", () => {
  it("reads a dollar amount with a word suffix as one number", () => {
    expect(check(body("I raised $5 million.", "founder:1:name"))[0]!.unknownNumbers).toEqual(["$5 million"]);
  });
  it("checks each name in a list, and only reports the unsupported one", () => {
    expect(check(body("I work with Kotlin & Java.", "startup:1:tech"))[0]!.unknownEntities).toEqual(["Java"]);
    expect(check(body("I work with Kotlin and Java.", "startup:1:tech"))[0]!.unknownEntities).toEqual(["Java"]);
    expect(check(body("I work with Kotlin and Java.", "proof:1"))).toEqual([]);
  });
  it("does not read everyday acronyms or weekdays as names", () => {
    expect(check(body("My PR landed, ASAP I can show you on Monday.", "proof:1"))).toEqual([]);
  });
});
