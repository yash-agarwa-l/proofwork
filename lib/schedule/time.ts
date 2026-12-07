const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
/** 09:30 and 11:00 in Asia/Kolkata, as minutes after midnight. The end is exclusive. */
const WINDOW_START = 9 * 60 + 30;
const WINDOW_END = 11 * 60;

export interface SlotOptions {
  /** Returns a number in [0, 1). Injected so tests are deterministic. */
  random?: () => number;
  /** Times that are already scheduled. A new slot never shares a minute with one of them. */
  taken?: Date[];
}

/**
 * The next weekday slot between 09:30 and 11:00 in Asia/Kolkata (no daylight saving), at least a minute after `now`.
 * The minute is picked at random among those still free, so several emails do not go out together.
 */
export function nextSendSlot(now: Date, opts: SlotOptions = {}): Date {
  const random = opts.random ?? Math.random;
  const pick = (n: number) => Math.min(n - 1, Math.floor(random() * n));
  const takenMinutes = new Set((opts.taken ?? []).map((d) => Math.floor(d.getTime() / MINUTE_MS)));
  let istMidnight = Math.floor((now.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS;
  for (let i = 0; i < 21; i++, istMidnight += DAY_MS) {
    const weekday = new Date(istMidnight).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const midnight = istMidnight - IST_OFFSET_MS;
    const first = Math.max(WINDOW_START, Math.ceil((now.getTime() + MINUTE_MS - midnight) / MINUTE_MS));
    const free: number[] = [];
    for (let m = first; m < WINDOW_END; m++) {
      if (!takenMinutes.has(Math.floor((midnight + m * MINUTE_MS) / MINUTE_MS))) free.push(m);
    }
    if (free.length === 0) continue;
    const minute = free[pick(free.length)]!;
    return new Date(midnight + minute * MINUTE_MS + pick(60) * 1000);
  }
  throw new Error("No free send slot in the next three weeks.");
}
