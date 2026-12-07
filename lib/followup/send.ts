import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { Candidate } from "@/db/schema";
import { getChosenEmail } from "@/lib/emailfinder/service";
import { notFound } from "@/lib/http";
import { checkGates, GateError } from "@/lib/mail/gates";
import { deliver, MailError, type Transport } from "@/lib/mail/send";
import { ensureProofPage } from "@/lib/tracking/proof-page";
import { followUpState, loadForFollowUp, subjectOf, viewOf } from "./service";

const SEND_LOCK = "proofwork-send";

/**
 * Sends one follow-up draft through the same gates and delivery as the first email.
 * The row is claimed (draft to sending) under the same advisory lock, so two requests cannot both send it.
 */
export async function sendFollowUp(
  candidate: Candidate, outreachId: string, number: number, opts: { confirmRisk?: boolean; transport?: Transport; now?: Date } = {},
) {
  const db = await getDb();
  const now = opts.now ?? new Date();
  const seen = await loadForFollowUp(db, outreachId, candidate.id);
  if (!seen) throw notFound();
  const target = seen.followUps.find((f) => f.number === number);
  if (!target) throw notFound();
  if (target.status !== "draft") throw new GateError(409, "This follow-up was already sent.", "already_sent");
  const slug = (await ensureProofPage(candidate.id, outreachId)).slug;
  const view = await viewOf(seen, target, slug);
  if (!view.canSend) throw new GateError(422, "This follow-up still has problems to fix before it can be sent.", "blocked", view.problems);
  const chosen = await getChosenEmail(seen.row.founderId);

  const claim = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${SEND_LOCK}))`);
    const l = await loadForFollowUp(tx as unknown as typeof db, outreachId, candidate.id);
    const f = l?.followUps.find((x) => x.number === number);
    if (!l || !f || f.status !== "draft") throw new GateError(409, "This follow-up was already sent.", "already_sent");
    if (f.body !== target.body) throw new GateError(409, "This follow-up changed while sending. Check it and send again.", "changed");
    const state = followUpState({ ...l, followUps: l.followUps.filter((x) => x.id !== f.id) }, now);
    if (state.kind === "none") throw new GateError(409, state.why, "no_follow_up");
    if (number === 2 && !l.followUps.find((x) => x.number === 1)?.sentAt) throw new GateError(409, "Send the first follow-up before the second.", "not_yet");
    const address = chosen && chosen.address === l.row.toAddress ? { class: chosen.class, catchAll: chosen.catchAll } : null;
    const gate = await checkGates(tx as unknown as typeof db, {
      candidateId: candidate.id, row: l.row, draft: view, address, confirmRisk: opts.confirmRisk, now,
    });

    const claimed = await tx.update(schema.followUp).set({ status: "sending" })
      .where(and(eq(schema.followUp.id, f.id), eq(schema.followUp.status, "draft"))).returning();
    if (claimed.length === 0) throw new GateError(409, "This follow-up was already sent.", "already_sent");
    return { gate, l, f: claimed[0]! };
  });

  const restore = () => db.update(schema.followUp).set({ status: "draft" })
    .where(and(eq(schema.followUp.id, claim.f.id), eq(schema.followUp.status, "sending")));

  let delivery;
  try {
    delivery = await deliver(
      { intendedTo: claim.gate.intendedTo, subject: subjectOf(claim.l), text: claim.f.body, candidate: { name: candidate.fullName, email: candidate.email },
        thread: [claim.l.row.messageId, ...claim.l.followUps.filter((x) => x.number < number).map((x) => x.messageId)].filter((x): x is string => Boolean(x)) },
      { transport: opts.transport, forceSimulated: claim.gate.forceSimulated },
    );
  } catch (e) {
    await restore();
    throw new GateError(502, e instanceof MailError ? e.message : "The email could not be sent. Nothing was sent.", "send_failed");
  }
  try {
    await db.transaction(async (tx) => {
      const done = await tx.update(schema.followUp).set({
        status: "sent", sentAt: new Date(), messageId: delivery.messageId, sentVia: delivery.via, sentMessage: delivery.message,
      }).where(and(eq(schema.followUp.id, claim.f.id), eq(schema.followUp.status, "sending"))).returning({ id: schema.followUp.id });
      if (done.length === 0) throw new Error("claim lost");
      await tx.update(schema.outreach).set({ followUpCount: sql`${schema.outreach.followUpCount} + 1` }).where(eq(schema.outreach.id, outreachId));
      await tx.insert(schema.auditLog).values({ actor: candidate.id, action: "send_follow_up", entity: "outreach", entityId: outreachId, detail: { number, via: delivery.via } });
    });
  } catch {
    console.error(`[mail] follow-up ${claim.f.id} was sent but could not be saved. It stays as sending.`);
    throw new GateError(500, "The follow-up was sent, but we could not save that. Do not send it again.", "send_failed");
  }
  const fresh = await loadForFollowUp(db, outreachId, candidate.id);
  const row = fresh!.followUps.find((x) => x.number === number)!;
  return { followUp: await viewOf(fresh!, row, slug), note: claim.gate.downgradeNote };
}
