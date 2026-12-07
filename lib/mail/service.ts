import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { Candidate } from "@/db/schema";
import { editRatio, loadDraft } from "@/lib/compose/service";
import { canSend } from "@/lib/compose/service";
import type { OutreachDraft } from "@/lib/contracts";
import { getChosenEmail } from "@/lib/emailfinder/service";
import { GateError, checkGates } from "./gates";
import { deliver, MailError, type Transport } from "./send";

const SENDABLE = ["draft", "scheduled"] as const;
const SEND_LOCK = "proofwork-send";

const sameContent = (a: OutreachDraft, b: OutreachDraft) =>
  a.subject === b.subject && a.body === b.body && JSON.stringify(a.sentences) === JSON.stringify(b.sentences);

/**
 * Checks every gate, claims the row, sends, and records what was sent.
 * The cap check and the claim happen in one transaction under an advisory lock, so parallel requests cannot go over the cap or send twice.
 */
export async function sendOutreach(
  candidate: Candidate, outreachId: string, opts: { confirmRisk?: boolean; transport?: Transport; now?: Date } = {},
): Promise<{ draft: OutreachDraft; note: string | null }> {
  const db = await getDb();
  const seen = await loadDraft(candidate, outreachId);
  if (!(SENDABLE as readonly string[]).includes(seen.status)) throw new GateError(409, "This email was already sent.", "already_sent");
  const chosen = await getChosenEmail(seen.founderId);

  const claim = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${SEND_LOCK}))`);
    const [row] = await tx.select().from(schema.outreach)
      .where(and(eq(schema.outreach.id, outreachId), eq(schema.outreach.candidateId, candidate.id)));
    if (!row || !(SENDABLE as readonly string[]).includes(row.status)) throw new GateError(409, "This email was already sent.", "already_sent");
    const address = chosen && chosen.address === row.toAddress ? { class: chosen.class, catchAll: chosen.catchAll } : null;
    const gate = await checkGates(tx as unknown as typeof db, {
      candidateId: candidate.id, row, draft: seen, address, confirmRisk: opts.confirmRisk, now: opts.now,
    });
    const claimed = await tx.update(schema.outreach).set({ status: "sending" })
      .where(and(eq(schema.outreach.id, outreachId), eq(schema.outreach.candidateId, candidate.id), inArray(schema.outreach.status, [...SENDABLE])))
      .returning();
    if (claimed.length === 0) throw new GateError(409, "This email was already sent.", "already_sent");
    return { gate, row: claimed[0]!, previous: row.status };
  });

  const restore = () => db.update(schema.outreach).set({ status: claim.previous })
    .where(and(eq(schema.outreach.id, outreachId), eq(schema.outreach.status, "sending")));

  // Build the message from what is stored now. If it changed since the gates ran, check it again.
  let fresh: OutreachDraft;
  try {
    fresh = await loadDraft(candidate, outreachId);
    if (!sameContent(seen, fresh)) {
      const verdict = canSend(fresh);
      if (!verdict.ok) {
        await restore();
        throw new GateError(422, "The email changed while sending and now has problems to fix.", "blocked", verdict.problems);
      }
    }
  } catch (e) {
    if (!(e instanceof GateError)) await restore();
    throw e;
  }

  let delivery;
  try {
    delivery = await deliver(
      { intendedTo: claim.gate.intendedTo, subject: fresh.subject, text: fresh.body, candidate: { name: candidate.fullName, email: candidate.email } },
      { transport: opts.transport, forceSimulated: claim.gate.forceSimulated },
    );
  } catch (e) {
    await restore();
    const message = e instanceof MailError ? e.message : "The email could not be sent. Nothing was sent.";
    throw new GateError(502, message, "send_failed");
  }

  try {
    const ratio = editRatio(claim.row.aiBodyOriginal ?? fresh.body, fresh.body);
    await db.transaction(async (tx) => {
      const done = await tx.update(schema.outreach).set({
        status: "sent", sentAt: new Date(), messageId: delivery.messageId, sentVia: delivery.via, sentMessage: delivery.message, editRatio: ratio,
      }).where(and(eq(schema.outreach.id, outreachId), eq(schema.outreach.status, "sending"))).returning({ id: schema.outreach.id });
      if (done.length === 0) throw new Error("claim lost");
      await tx.insert(schema.auditLog).values({
        actor: candidate.id, action: "send", entity: "outreach", entityId: outreachId,
        detail: { via: delivery.via, editRatio: ratio, downgraded: claim.gate.forceSimulated },
      });
    });
  } catch {
    // Sent, but not saved. Leave it as sending: putting it back to draft could send it twice.
    console.error(`[mail] outreach ${outreachId} was sent but could not be saved. It stays as sending.`);
    throw new GateError(500, "The email was sent, but we could not save that. Do not send it again.", "send_failed");
  }
  return { draft: await loadDraft(candidate, outreachId), note: claim.gate.downgradeNote };
}
