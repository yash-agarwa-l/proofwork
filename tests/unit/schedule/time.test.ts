import { describe, expect, it } from "vitest";
import { nextSendSlot } from "@/lib/schedule/time";

const ist = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().replace("Z", "");
const mid = () => 0.5;

describe("nextSendSlot", () => {
  it("uses today when the window has not passed yet", () => {
    const s = nextSendSlot(new Date("2026-12-07T01:00:00Z"), { random: mid }); // Monday 06:30 IST
    expect(ist(s).slice(0, 10)).toBe("2026-12-07");
  });
  it("stays inside 09:30 to 11:00 India time for any random value", () => {
    for (const r of [0, 0.37, 0.999999]) {
      const s = ist(nextSendSlot(new Date("2026-12-07T01:00:00Z"), { random: () => r }));
      expect(s.slice(11, 16) >= "09:30" && s.slice(11, 16) < "11:00").toBe(true);
    }
  });
  it("moves to the next weekday after the window", () => {
    expect(ist(nextSendSlot(new Date("2026-12-07T08:00:00Z"), { random: mid })).slice(0, 10)).toBe("2026-12-08"); // Mon 13:30 IST
  });
  it("skips the weekend", () => {
    expect(ist(nextSendSlot(new Date("2026-12-11T08:00:00Z"), { random: mid })).slice(0, 10)).toBe("2026-12-14"); // Fri afternoon
    expect(ist(nextSendSlot(new Date("2026-12-12T05:00:00Z"), { random: mid })).slice(0, 10)).toBe("2026-12-14"); // Saturday
    expect(ist(nextSendSlot(new Date("2026-12-13T05:00:00Z"), { random: mid })).slice(0, 10)).toBe("2026-12-14"); // Sunday
  });
  it("uses the India day, not the UTC day", () => {
    // 19:00 UTC on Monday is 00:30 IST on Tuesday, so Tuesday's window is still ahead.
    expect(ist(nextSendSlot(new Date("2026-12-07T19:00:00Z"), { random: mid })).slice(0, 10)).toBe("2026-12-08");
    // 19:00 UTC on Friday is already Saturday in India.
    expect(ist(nextSendSlot(new Date("2026-12-11T19:00:00Z"), { random: mid })).slice(0, 10)).toBe("2026-12-14");
  });
  it("starts after now when now is inside the window", () => {
    const now = new Date("2026-12-07T04:50:00Z"); // 10:20 IST
    const s = nextSendSlot(now, { random: () => 0 });
    expect(s.getTime()).toBeGreaterThan(now.getTime());
    expect(ist(s).slice(0, 10)).toBe("2026-12-07");
  });
  it("never shares a minute with a taken slot, and rolls over when a day is full", () => {
    const now = new Date("2026-12-07T01:00:00Z");
    const taken: Date[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < 90; i++) {
      const s = nextSendSlot(now, { taken, random: Math.random });
      const minute = Math.floor(s.getTime() / 60_000);
      expect(seen.has(minute)).toBe(false);
      seen.add(minute);
      taken.push(s);
    }
    expect(ist(nextSendSlot(now, { taken, random: mid })).slice(0, 10)).toBe("2026-12-08");
  });
});
