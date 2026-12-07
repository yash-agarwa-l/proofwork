import type { ProofItem, Startup } from "@/db/schema";
import { istDayStart } from "@/lib/mail/gates";

export const MAX_FOLLOW_UPS = 2;
/** Business days after the first email at which each follow-up becomes due. */
export const DUE_AFTER_BUSINESS_DAYS = { 1: 4, 2: 9 } as const;
export const MAX_FOLLOW_UP_WORDS = 70;

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 5.5 * 3_600_000;
const weekday = (d: Date) => new Date(d.getTime() + IST_OFFSET_MS).getUTCDay();

/** The start (00:00 IST) of the day that is `n` Monday-to-Friday days after `from`'s IST day. Public holidays are not known. */
export function addBusinessDays(from: Date, n: number): Date {
  let day = istDayStart(from);
  let left = n;
  while (left > 0) {
    day = new Date(day.getTime() + DAY_MS);
    const w = weekday(day);
    if (w !== 0 && w !== 6) left--;
  }
  return day;
}

/** When follow-up `number` becomes due, counted from the first email's send time. Pure. */
export function dueAt(sentAt: Date, number: 1 | 2): Date {
  return addBusinessDays(sentAt, DUE_AFTER_BUSINESS_DAYS[number]);
}

export const isDue = (sentAt: Date, number: 1 | 2, now: Date) => now.getTime() >= dueAt(sentAt, number).getTime();

export type NewThing =
  | { kind: "proof"; reason: string; proofItemId: string }
  | { kind: "signal"; reason: string }
  | { kind: "manual"; reason: string };

/**
 * Something that did not exist at the last email: a verified proof item created after it, or recent news dated after it.
 * News counts only with a source link. Pure.
 */
export function findNewThing(args: {
  lastEmailAt: Date;
  proofItems: Pick<ProofItem, "id" | "title" | "verified" | "createdAt">[];
  startup: Pick<Startup, "recentSignal" | "recentSignalDate" | "recentSignalUrl">;
  /** Proof already used in an earlier follow-up. */
  usedProofIds?: string[];
}): NewThing | null {
  const used = new Set(args.usedProofIds ?? []);
  const proof = args.proofItems
    .filter((p) => p.verified && !used.has(p.id) && p.createdAt.getTime() > args.lastEmailAt.getTime())
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  if (proof) return { kind: "proof", reason: `New proof since your last email: ${proof.title}`, proofItemId: proof.id };
  const { recentSignal, recentSignalDate, recentSignalUrl } = args.startup;
  if (recentSignal && recentSignalUrl && recentSignalDate) {
    const signalDay = new Date(`${recentSignalDate}T00:00:00+05:30`).getTime();
    if (signalDay > istDayStart(args.lastEmailAt).getTime()) return { kind: "signal", reason: `News since your last email: ${recentSignal}` };
  }
  return null;
}

/** Statuses that end follow-ups for good: a reply, a decline, a bounce, or the candidate's own call. */
export const STOPPING = new Set(["replied", "meeting", "declined", "bounced", "no_reply", "draft", "scheduled", "sending"]);
