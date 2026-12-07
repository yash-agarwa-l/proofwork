import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { Candidate } from "@/db/schema";
import { canSend, loadDraft } from "@/lib/compose/service";
import type { OutreachDraft } from "@/lib/contracts";
import { getChosenEmail } from "@/lib/emailfinder/service";
import { HttpError } from "@/lib/http";
import { GateError, checkGates } from "@/lib/mail/gates";
import { nextSendSlot } from "./time";

export const confirmKey = (outreachId: string) => `schedule:confirm:${outreachId}`;

/**
 * Runs the same checks as sending, then books the next slot. A blocked email cannot be scheduled.
 * The checks run again when the tick sends it, and they decide then.
 */
export async function scheduleOutreach(
  candidate: Candidate, outreachId: string, opts: { confirmRisk?: boolean; now?: Date; random?: () => number } = {},
): Promise<OutreachDraft> {
  const db = await getDb();
  const now = opts.now ?? new Date();
  const draft = await loadDraft(candidate, outreachId);
  if (draft.status !== "draft" && draft.status !== "scheduled") throw new HttpError(409, "This email was already sent.", "already_sent");
  const [row] = await db.select().from(schema.outreach)
    .where(and(eq(schema.outreach.id, outreachId), eq(schema.outreach.candidateId, candidate.id)));
  if (!row) throw new HttpError(404, "Not found", "not_found");
  const chosen = await getChosenEmail(row.founderId);
  const address = chosen && chosen.address === row.toAddress ? { class: chosen.class, catchAll: chosen.catchAll } : null;
  try {
    await checkGates(db, { candidateId: candidate.id, row, draft, address, confirmRisk: opts.confirmRisk, now });
  } catch (e) {
    // Today's cap says nothing about a later day. It is checked again at send time.
    if (!(e instanceof GateError && e.code === "cap_reached")) throw e;
  }
  if (!canSend(draft).ok) throw new GateError(422, "This email still has problems to fix.", "blocked");

  const others = await db.select({ at: schema.outreach.scheduledFor }).from(schema.outreach)
    .where(and(eq(schema.outreach.status, "scheduled"), isNotNull(schema.outreach.scheduledFor), sql`${schema.outreach.id} <> ${outreachId}`));
  const slot = nextSendSlot(now, { random: opts.random, taken: others.flatMap((o) => (o.at ? [o.at] : [])) });
  const done = await db.update(schema.outreach).set({ status: "scheduled", scheduledFor: slot })
    .where(and(eq(schema.outreach.id, outreachId), eq(schema.outreach.candidateId, candidate.id), inArray(schema.outreach.status, ["draft", "scheduled"])))
    .returning({ id: schema.outreach.id });
  if (done.length === 0) throw new HttpError(409, "This email was already sent.", "already_sent");
  await db.insert(schema.appState).values({ key: confirmKey(outreachId), value: { confirmRisk: opts.confirmRisk === true } })
    .onConflictDoUpdate({ target: schema.appState.key, set: { value: { confirmRisk: opts.confirmRisk === true }, updatedAt: new Date() } });
  return loadDraft(candidate, outreachId);
}

export async function unscheduleOutreach(candidate: Candidate, outreachId: string): Promise<OutreachDraft> {
  const db = await getDb();
  await loadDraft(candidate, outreachId);
  const done = await db.update(schema.outreach).set({ status: "draft", scheduledFor: null })
    .where(and(eq(schema.outreach.id, outreachId), eq(schema.outreach.candidateId, candidate.id), eq(schema.outreach.status, "scheduled")))
    .returning({ id: schema.outreach.id });
  if (done.length === 0) throw new HttpError(409, "This email is not scheduled.", "not_scheduled");
  await db.delete(schema.appState).where(eq(schema.appState.key, confirmKey(outreachId)));
  return loadDraft(candidate, outreachId);
}
