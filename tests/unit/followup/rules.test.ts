import { describe, expect, it } from "vitest";
import { buildFollowUpSentences, followUpProblems } from "@/lib/followup/draft";
import { addBusinessDays, dueAt, findNewThing, isDue } from "@/lib/followup/rules";
import { computeFunnel, strongestSignal } from "@/lib/tracking/funnel";

const ist = (s: string) => new Date(`${s}+05:30`);

describe("business days (India, Monday to Friday)", () => {
  it("skips weekends", () => {
    expect(addBusinessDays(ist("2026-12-03T10:00:00"), 4)).toEqual(ist("2026-12-09T00:00:00"));
    expect(dueAt(ist("2026-12-07T10:00:00"), 1)).toEqual(ist("2026-12-11T00:00:00"));
    expect(dueAt(ist("2026-12-07T10:00:00"), 2)).toEqual(ist("2026-12-18T00:00:00"));
  });
  it("uses the IST day, not the UTC day", () => {
    // 00:30 IST on Saturday is still Friday in UTC.
    expect(addBusinessDays(ist("2026-12-05T00:30:00"), 1)).toEqual(ist("2026-12-07T00:00:00"));
  });
  it("is due on the day, not before", () => {
    const sent = ist("2026-12-01T10:00:00");
    expect(isDue(sent, 1, ist("2026-12-06T23:59:00"))).toBe(false);
    expect(isDue(sent, 1, ist("2026-12-07T00:00:00"))).toBe(true);
  });
});

describe("something new", () => {
  const startup = { recentSignal: "Ledgerly raised a seed round", recentSignalDate: "2026-11-20", recentSignalUrl: "https://news.example/l" };
  const last = ist("2026-12-01T10:00:00");
  const item = (createdAt: string, verified = true) => ({ id: "p1", title: "Audit tool", verified, createdAt: new Date(createdAt) });
  it("needs a verified proof item made after the email, or later news", () => {
    expect(findNewThing({ lastEmailAt: last, proofItems: [item("2026-11-30T00:00:00Z")], startup })).toBeNull();
    expect(findNewThing({ lastEmailAt: last, proofItems: [item("2026-12-03T00:00:00Z", false)], startup })).toBeNull();
    expect(findNewThing({ lastEmailAt: last, proofItems: [item("2026-12-03T00:00:00Z")], startup })?.kind).toBe("proof");
    expect(findNewThing({ lastEmailAt: last, proofItems: [], startup: { ...startup, recentSignalDate: "2026-12-02" } })?.kind).toBe("signal");
    expect(findNewThing({ lastEmailAt: last, proofItems: [], startup: { ...startup, recentSignalDate: "2026-12-02", recentSignalUrl: null } })).toBeNull();
  });
});

describe("draft rules", () => {
  it("names the new thing first, with one ask", () => {
    const s = buildFollowUpSentences({ thing: { kind: "manual", reason: "x" }, ctx: { founderFirstName: "Asha", startupName: "Ledgerly" }, startup: { id: "s", recentSignal: null }, manualText: "I shipped a ledger audit tool." });
    expect(s.map((x) => x.kind)).toEqual(["greeting", "opinion", "ask", "signoff"]);
    expect(followUpProblems(s)).toEqual([]);
  });
  it("rejects nudges and long text", () => {
    const mk = (text: string) => [{ text: "Hi A,", kind: "greeting" as const, factIds: [] }, { text, kind: "opinion" as const, factIds: [] }, { text: "Call?", kind: "ask" as const, factIds: [] }];
    expect(followUpProblems(mk("Just following up on my note."))).not.toEqual([]);
    expect(followUpProblems(mk("Bumping this to the top."))).not.toEqual([]);
    expect(followUpProblems(mk("word ".repeat(80)))[0]).toContain("70");
  });
});

describe("funnel", () => {
  const row = (status: "sent" | "viewed" | "replied" | "draft", realViews: number, signal: "stack" | "alumni" | null) => ({ status, realViews, signal });
  it("shows counts only with fewer than 10 sent", () => {
    const f = computeFunnel([row("sent", 0, "stack"), row("replied", 1, "stack"), row("draft", 0, null)]);
    expect(f).toMatchObject({ sent: 2, viewed: 1, replied: 1, enoughData: false, replyRate: null, viewRate: null });
    expect(f.bySignal[0]).toMatchObject({ signal: "stack", sent: 2, replied: 1, rate: null });
  });
  it("gives rates from 10 sent", () => {
    const rows = [...Array.from({ length: 8 }, () => row("sent", 0, "alumni")), row("replied", 1, "stack"), row("viewed", 2, "stack")];
    expect(computeFunnel(rows)).toMatchObject({ sent: 10, viewed: 2, replied: 1, replyRate: 10, viewRate: 20 });
  });
  it("picks the signal that weighed most", () => {
    expect(strongestSignal([{ signal: "stack", weight: 0.25, value: 0.2, text: "", factIds: [] }, { signal: "alumni", weight: 0.2, value: 1, text: "", factIds: [] }])).toBe("alumni");
    expect(strongestSignal([])).toBeNull();
  });
});
