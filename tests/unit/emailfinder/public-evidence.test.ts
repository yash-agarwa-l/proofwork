import { expect, it } from "vitest";
import { describeEvidence } from "@/lib/emailfinder/scoring";
import { classifyRcpt } from "@/lib/emailfinder/smtp";

const base = { hasMx: true, smtp: "accepted" as const, catchAll: false, domainTested: true, prior: 0, pattern: "{first}.{last}" };

it("keeps the pattern out of public evidence, since it would undo the masking", () => {
  const learned = { ...base, matchesLearned: true, patternEvidence: "https://ledgerly.example/team ({first}.{last})" };
  expect(describeEvidence(learned)).not.toContain("{");
  expect(describeEvidence(learned)).toContain("https://ledgerly.example/team");
  expect(describeEvidence({ ...base, matchesLearned: false })).not.toContain("{");
  expect(describeEvidence({ ...learned, revealPattern: true })).toContain("{first}.{last}");
});

it("does not blame the recipient when the server refuses the sender", () => {
  expect(classifyRcpt(550, "5.1.8 Sender domain not found").result).toBe("unknown");
  expect(classifyRcpt(553, "5.1.7 Invalid sender, user unknown").result).toBe("unknown");
  expect(classifyRcpt(550, "5.1.1 The email account does not exist").result).toBe("rejected");
});
