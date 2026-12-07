import { and, eq, gte, inArray, lt, ne, or, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { schema } from "@/db/client";
import type { Outreach } from "@/db/schema";
import type { EmailClass, OutreachDraft } from "@/lib/contracts";
import { canSend } from "@/lib/compose/service";
import { getEnv } from "@/lib/env";
import { HttpError } from "@/lib/http";
import { requireOwner } from "@/lib/session";

export const DEMO_GMAIL_PER_VISITOR = 3;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Midnight at the start of the current day in Asia/Kolkata, as a Date. India has no daylight saving. */
export function istDayStart(now: Date): Date {
  return new Date(Math.floor((now.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS);
}

export class GateError extends HttpError {
  constructor(status: number, message: string, code: string, public problems?: string[]) {
    super(status, message, code);
  }
}

/** The address itself, then each domain above it: a@x.y.com gives x.y.com and y.com. */
export function suppressionKeys(address: string): string[] {
  const lower = address.trim().toLowerCase();
  const labels = (lower.split("@")[1] ?? "").split(".").filter(Boolean);
  const keys = [lower];
  for (let i = 0; i + 1 < labels.length; i++) keys.push(labels.slice(i).join("."));
  return keys;
}

export interface GateInput {
  candidateId: string;
  row: Pick<Outreach, "id" | "toAddress">;
  draft: Pick<OutreachDraft, "lint" | "grounding" | "sentences">;
  /** The class and catch-all flag of the founder's chosen address, or null when unknown. */
  address: { class: EmailClass; catchAll: boolean | null } | null;
  confirmRisk?: boolean;
  now?: Date;
}
export interface GateResult {
  /** The founder's address as intended, or null when none was found. */
  intendedTo: string | null;
  /** True when the visitor's three demo emails for today are used, so this one is only simulated. */
  forceSimulated: boolean;
  downgradeNote: string | null;
}

/** Every check that must pass before an email is claimed. All of them use the founder's address, not the demo reroute. Call it inside the claim transaction. */
export async function checkGates(db: Db, input: GateInput): Promise<GateResult> {
  const env = getEnv();
  if (!env.DEMO_MODE) await requireOwner();

  const verdict = canSend(input.draft);
  if (!verdict.ok) throw new GateError(422, "This email still has problems to fix before it can be sent.", "blocked", verdict.problems);

  const intendedTo = input.row.toAddress?.trim() || null;
  if (intendedTo === null) {
    if (!(env.DEMO_MODE && env.MAIL_TRANSPORT === "simulated")) {
      throw new GateError(422, "No address was found for this founder, so there is nowhere to send this.", "blocked", ["No address was found for this founder."]);
    }
    if (!input.confirmRisk) throw new GateError(409, "No address was found for this founder. In demo mode you can still simulate the send.", "needs_confirmation");
  } else {
    if (input.address?.class === "invalid") {
      throw new GateError(422, "This address is known not to work, so it cannot be used.", "blocked", ["The address is marked invalid."]);
    }
    const risky = !input.address || input.address.class === "risky" || input.address.class === "guess" || input.address.catchAll !== false;
    if (risky && !input.confirmRisk) {
      throw new GateError(409, "This address is not confirmed. Confirm that you want to send anyway.", "needs_confirmation");
    }
    const hits = await db.select({ value: schema.suppression.value }).from(schema.suppression)
      .where(inArray(sql<string>`lower(${schema.suppression.value})`, suppressionKeys(intendedTo)));
    if (hits.length > 0) throw new GateError(422, "This founder or their company asked not to be contacted, so this email cannot be sent.", "suppressed");
  }

  const now = input.now ?? new Date();
  const start = istDayStart(now);
  const end = new Date(start.getTime() + DAY_MS);
  // Emails that are being sent right now count too, so parallel requests cannot go over the cap.
  // Simulated sends reach nobody, so they neither count nor are limited.
  const today = or(and(eq(schema.outreach.sentVia, "gmail"), gte(schema.outreach.sentAt, start), lt(schema.outreach.sentAt, end)), eq(schema.outreach.status, "sending"));
  const [total] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.outreach).where(and(today, ne(schema.outreach.id, input.row.id)));
  // Follow-ups are emails too.
  const f = schema.followUp;
  const followUps = or(and(eq(f.sentVia, "gmail"), gte(f.sentAt, start), lt(f.sentAt, end)), eq(f.status, "sending"));
  const [follow] = await db.select({ all: sql<number>`count(*)::int`, own: sql<number>`(count(*) filter (where ${schema.outreach.candidateId} = ${input.candidateId}))::int` })
    .from(f).innerJoin(schema.outreach, eq(schema.outreach.id, f.outreachId)).where(followUps);
  if (env.MAIL_TRANSPORT === "gmail" && (total?.n ?? 0) + (follow?.all ?? 0) >= env.DAILY_SEND_CAP) {
    throw new GateError(429, `The daily limit of ${env.DAILY_SEND_CAP} emails is used up. Try again tomorrow (India time).`, "cap_reached");
  }

  let forceSimulated = false;
  let downgradeNote: string | null = null;
  if (env.DEMO_MODE && env.MAIL_TRANSPORT === "gmail") {
    const mine = or(and(eq(schema.outreach.sentVia, "gmail"), gte(schema.outreach.sentAt, start), lt(schema.outreach.sentAt, end)), eq(schema.outreach.status, "sending"));
    const [own] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.outreach)
      .where(and(eq(schema.outreach.candidateId, input.candidateId), mine, ne(schema.outreach.id, input.row.id)));
    if ((own?.n ?? 0) + (follow?.own ?? 0) >= DEMO_GMAIL_PER_VISITOR) {
      forceSimulated = true;
      downgradeNote = `You have used your ${DEMO_GMAIL_PER_VISITOR} demo emails for today, so this one was simulated. Nothing was delivered.`;
    }
  }
  return { intendedTo, forceSimulated, downgradeNote };
}
