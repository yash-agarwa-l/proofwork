import { randomUUID } from "node:crypto";
import { and, asc, eq, lte, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { getEnv } from "@/lib/env";
import { checkMailbox } from "@/lib/mailbox";
import type { MailboxClient } from "@/lib/mailbox";
import { GateError } from "@/lib/mail/gates";
import { sendOutreach } from "@/lib/mail/service";
import { confirmKey } from "./service";

export const TICK_LEASE_KEY = "cron:tick_lease";
const LEASE_MS = 5 * 60 * 1000;
export const MAX_SENDS_PER_TICK = 10;

export interface TickResult {
  ran: boolean;
  sent: number;
  returnedToDraft: number;
  skipped: number;
  replies: number;
  bounces: number;
  followUps: number;
  failedSteps: number;
}

/** Takes the lease unless another tick holds one that has not expired. The lease expires on its own. */
export async function acquireLease(now: Date): Promise<string | null> {
  const db = await getDb();
  const token = randomUUID();
  const value = JSON.stringify({ owner: token, until: new Date(now.getTime() + LEASE_MS).toISOString() });
  const res = (await db.execute(sql`
    insert into app_state (key, value, updated_at) values (${TICK_LEASE_KEY}, ${value}::jsonb, ${now.toISOString()}::timestamptz)
    on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at
    where (app_state.value->>'until')::timestamptz <= ${now.toISOString()}::timestamptz
    returning key`)) as unknown as { rows: unknown[] };
  return res.rows.length > 0 ? token : null;
}

async function releaseLease(token: string) {
  const db = await getDb();
  await db.delete(schema.appState).where(and(eq(schema.appState.key, TICK_LEASE_KEY), sql`${schema.appState.value}->>'owner' = ${token}`));
}

async function backToDraft(id: string, note: string) {
  const db = await getDb();
  const o = schema.outreach;
  const [row] = await db.select({ notes: o.notes }).from(o).where(eq(o.id, id));
  await db.update(o).set({ status: "draft", scheduledFor: null, notes: [row?.notes, note].filter(Boolean).join("\n") })
    .where(and(eq(o.id, id), eq(o.status, "scheduled")));
  await db.delete(schema.appState).where(eq(schema.appState.key, confirmKey(id)));
}

async function sendDue(now: Date, res: TickResult) {
  const db = await getDb();
  const o = schema.outreach;
  const due = await db.select({ id: o.id, candidateId: o.candidateId }).from(o)
    .where(and(eq(o.status, "scheduled"), lte(o.scheduledFor, now))).orderBy(asc(o.scheduledFor)).limit(MAX_SENDS_PER_TICK);
  const env = getEnv();
  for (const d of due) {
    // A real send needs the owner, and a scheduled job has no cookie. The gate stays as it is.
    if (!env.DEMO_MODE) {
      await backToDraft(d.id, "Scheduled sends are not allowed with real sending on. Review it and send it yourself.");
      res.returnedToDraft++;
      continue;
    }
    const [cand] = await db.select().from(schema.candidate).where(eq(schema.candidate.id, d.candidateId));
    if (!cand) { res.skipped++; continue; }
    const [state] = await db.select().from(schema.appState).where(eq(schema.appState.key, confirmKey(d.id)));
    const confirmRisk = (state?.value as { confirmRisk?: boolean } | undefined)?.confirmRisk === true;
    try {
      await sendOutreach(cand, d.id, { confirmRisk, now });
      await db.delete(schema.appState).where(eq(schema.appState.key, confirmKey(d.id)));
      res.sent++;
    } catch (e) {
      if (e instanceof GateError && e.code === "already_sent") res.skipped++;
      else if (e instanceof GateError && (e.status === 422 || e.status === 409)) {
        await backToDraft(d.id, `The scheduled send was stopped: ${e.message}`);
        res.returnedToDraft++;
      } else {
        // The cap, or a mail server error. It stays scheduled and the next tick tries again.
        res.skipped++;
      }
    }
  }
}

/** One pass of scheduled work. One step failing does not stop the others. */
export async function runTick(opts: { now?: Date; mailbox?: MailboxClient } = {}): Promise<TickResult> {
  const now = opts.now ?? new Date();
  const res: TickResult = { ran: false, sent: 0, returnedToDraft: 0, skipped: 0, replies: 0, bounces: 0, followUps: 0, failedSteps: 0 };
  const lease = await acquireLease(now);
  if (!lease) return res;
  res.ran = true;
  try {
    try { await sendDue(now, res); } catch (e) { res.failedSteps++; console.error("[cron] sending failed", e instanceof Error ? e.name : "error"); }
    try {
      const m = await checkMailbox({ client: opts.mailbox, now });
      res.replies = m.replies;
      res.bounces = m.bounces;
    } catch (e) { res.failedSteps++; console.error("[cron] mailbox check failed", e instanceof Error ? e.name : "error"); }
    try {
      const mod = await import("@/lib/followup/service").catch(() => null);
      if (mod && typeof mod.suggestFollowUps === "function") {
        const r: unknown = await mod.suggestFollowUps(now);
        res.followUps = typeof r === "number" ? r : Array.isArray(r) ? r.length : typeof (r as { created?: unknown })?.created === "number" ? (r as { created: number }).created : 0;
      }
    } catch (e) { res.failedSteps++; console.error("[cron] follow-ups failed", e instanceof Error ? e.name : "error"); }
  } finally {
    await releaseLease(lease).catch(() => {});
  }
  return res;
}
