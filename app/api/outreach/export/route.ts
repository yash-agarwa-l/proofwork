import { loadBoardRows } from "@/lib/tracking/board";
import { toCsv } from "@/lib/tracking/csv";
import { route } from "@/lib/http";
import { requireCandidate } from "@/lib/session";
import { getDb, schema } from "@/db/client";
import { eq } from "drizzle-orm";

export const GET = route(async () => {
  const candidate = await requireCandidate();
  const rows = await loadBoardRows(candidate.id);
  const db = await getDb();
  const extra = await db.select({ id: schema.outreach.id, mode: schema.outreach.mode, subject: schema.outreach.subject, channel: schema.outreach.channel })
    .from(schema.outreach).where(eq(schema.outreach.candidateId, candidate.id));
  const by = new Map(extra.map((e) => [e.id, e]));
  // No founder email addresses: the columns are chosen, not the whole row.
  const csv = toCsv(
    ["founder", "startup", "status", "mode", "channel", "subject", "sent_at", "sent_via", "real_views", "proof_link", "notes"],
    rows.map((r) => [
      r.founderName, r.startupName, r.status, by.get(r.id)?.mode, by.get(r.id)?.channel, by.get(r.id)?.subject,
      r.sentAt?.toISOString(), r.sentVia, r.realViews, r.proof && !r.proof.revoked ? r.proof.url : "", r.notes,
    ]),
  );
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="proofwork-outreach.csv"', "cache-control": "no-store" } });
});
