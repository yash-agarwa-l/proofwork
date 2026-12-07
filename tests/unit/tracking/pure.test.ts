import { describe, expect, it } from "vitest";
import { OutreachStatus } from "@/lib/contracts";
import { isBotUserAgent } from "@/lib/tracking/bots";
import { csvCell, toCsv } from "@/lib/tracking/csv";
import { allowedTransitions, canTransition } from "@/lib/tracking/status";
import { hasValidSignature, MIN_DWELL_MS, signRenderToken, verifyRenderToken } from "@/lib/tracking/token";

describe("status transitions", () => {
  it("never lets a visitor set sending, sent or scheduled", () => {
    for (const from of OutreachStatus.options) {
      for (const to of ["sending", "sent", "scheduled"] as const) if (from !== to) expect(canTransition(from, to)).toBe(false);
    }
  });
  it("does not move a draft straight to viewed or replied", () => {
    expect(canTransition("draft", "viewed")).toBe(false);
    expect(canTransition("draft", "replied")).toBe(false);
    expect(allowedTransitions("draft")).toEqual([]);
  });
  it("allows the normal moves after sending", () => {
    expect(canTransition("sent", "replied")).toBe(true);
    expect(canTransition("viewed", "meeting")).toBe(true);
    expect(canTransition("replied", "meeting")).toBe(true);
    expect(canTransition("sent", "sent")).toBe(true);
  });
});

describe("bots", () => {
  it.each([
    "", "curl/8.4.0", "Wget/1.21", "python-requests/2.31", "Googlebot/2.1", "Mozilla/5.0 (Windows NT 10.0) via ggpht.com GoogleImageProxy",
    "Mozilla/5.0 Microsoft Office SafeLinks Protection", "Slackbot-LinkExpanding 1.0", "Mozilla/5.0 HeadlessChrome/120.0", "WhatsApp/2.23",
  ])("flags %j", (ua) => expect(isBotUserAgent(ua)).toBe(true));
  it("lets an ordinary phone browser through", () => {
    expect(isBotUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")).toBe(false);
  });
});

describe("render token", () => {
  const now = 1_800_000_000_000;
  it("accepts a signed token after 4 seconds", () => {
    const t = signRenderToken("abc1234567", now);
    expect(verifyRenderToken("abc1234567", t, now + MIN_DWELL_MS)).toMatchObject({ ok: true });
    expect(hasValidSignature("abc1234567", t)).toBe(true);
  });
  it("rejects too early, forged, other-slug and expired tokens", () => {
    const t = signRenderToken("abc1234567", now);
    expect(verifyRenderToken("abc1234567", t, now + 3000)).toEqual({ ok: false, reason: "too_early" });
    expect(verifyRenderToken("abc1234567", `${now - 60_000}.${t.split(".")[1]}`, now + 10_000)).toEqual({ ok: false, reason: "invalid" });
    expect(verifyRenderToken("abc1234567", "1.x", now)).toEqual({ ok: false, reason: "invalid" });
    expect(verifyRenderToken("other00000", t, now + 10_000)).toEqual({ ok: false, reason: "invalid" });
    expect(verifyRenderToken("abc1234567", t, now + 25 * 3600_000)).toEqual({ ok: false, reason: "expired" });
  });
});

describe("csv", () => {
  it("quotes per RFC 4180", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(3)).toBe("3");
  });
  it("neutralises formulas", () => {
    for (const s of ["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"]) expect(csvCell(s).replace(/^"/, "")).toMatch(/^'/);
    expect(csvCell("a=b")).toBe("a=b");
  });
  it("joins rows with CRLF", () => expect(toCsv(["a", "b"], [["1", "=2"]])).toBe("a,b\r\n1,'=2\r\n"));
});
