import type { OutreachStatus } from "@/lib/contracts";

/**
 * What a visitor may set by hand. The system sets sending, sent, scheduled (send flow),
 * viewed (first real view), replied and bounced (mail polling) on its own.
 */
const MANUAL: Record<OutreachStatus, OutreachStatus[]> = {
  draft: [],
  scheduled: ["draft"],
  sending: [],
  sent: ["viewed", "replied", "meeting", "no_reply", "declined", "bounced"],
  viewed: ["replied", "meeting", "no_reply", "declined", "bounced"],
  replied: ["meeting", "no_reply", "declined"],
  meeting: ["replied", "no_reply", "declined"],
  no_reply: ["replied", "meeting", "declined"],
  declined: ["replied", "meeting"],
  bounced: [],
};

export function allowedTransitions(from: OutreachStatus): OutreachStatus[] {
  return MANUAL[from];
}

/** Pure. Staying on the same status is always fine. */
export function canTransition(from: OutreachStatus, to: OutreachStatus): boolean {
  return from === to || MANUAL[from].includes(to);
}
