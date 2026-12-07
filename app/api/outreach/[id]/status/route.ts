import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { OutreachStatus } from "@/lib/contracts";
import { HttpError, json, notFound, readJson, route, uuidParam } from "@/lib/http";
import { requireCandidate } from "@/lib/session";
import { canTransition } from "@/lib/tracking/status";

const Body = z.object({
  status: OutreachStatus.optional(),
  notes: z.string().max(2000).optional(),
  proofRevoked: z.boolean().optional(),
});
const Out = z.object({ id: z.string(), status: OutreachStatus, notes: z.string().nullable(), proofRevoked: z.boolean().nullable() });

export const PATCH = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const candidate = await requireCandidate();
  const id = uuidParam((await ctx.params).id);
  const body = await readJson(req, Body);
  const db = await getDb();
  const [row] = await db.select().from(schema.outreach)
    .where(and(eq(schema.outreach.id, id), eq(schema.outreach.candidateId, candidate.id)));
  if (!row) throw notFound();
  if (body.status && !canTransition(row.status, body.status)) {
    throw new HttpError(409, `You can't move this from ${row.status} to ${body.status} by hand.`, "bad_transition");
  }
  const [page] = await db.select().from(schema.proofPage).where(eq(schema.proofPage.outreachId, id));
  if (body.proofRevoked !== undefined && !page) throw notFound("This email has no proof page yet.");

  const patch: Partial<typeof schema.outreach.$inferInsert> = {};
  if (body.status && body.status !== row.status) patch.status = body.status;
  if (body.notes !== undefined) patch.notes = body.notes.trim() || null;
  const [updated] = Object.keys(patch).length > 0
    ? await db.update(schema.outreach).set(patch)
      // The status check keeps a view or send that landed in between from being overwritten.
      .where(and(eq(schema.outreach.id, id), eq(schema.outreach.candidateId, candidate.id), eq(schema.outreach.status, row.status)))
      .returning()
    : [row];
  if (!updated) throw new HttpError(409, "This changed while you were editing. Reload and try again.", "conflict");
  let revoked = page?.revoked ?? null;
  if (body.proofRevoked !== undefined && page) {
    await db.update(schema.proofPage).set({ revoked: body.proofRevoked }).where(eq(schema.proofPage.id, page.id));
    revoked = body.proofRevoked;
  }
  return json(Out, { id, status: updated.status, notes: updated.notes, proofRevoked: revoked });
});
