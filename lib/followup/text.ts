import type { FollowUpState } from "./service";

const day = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

export function followUpLine(s: FollowUpState): string {
  switch (s.kind) {
    case "none": return s.why;
    case "waiting": return `Follow-up ${s.number} is due on ${day.format(s.dueAt)}.`;
    case "nothing_new": return "Nothing new to say yet. You can write what is new yourself.";
    case "ready": return `Follow-up ${s.number} is ready: ${s.thing.reason}.`;
    case "drafted": return `Follow-up ${s.number} is a draft to review.`;
  }
}
