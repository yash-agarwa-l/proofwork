import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { saveDraft } from "@/lib/compose/service";
import { noteFactId } from "@/lib/facts";
import { HttpError, json, notFound, readJson, route, uuidParam } from "@/lib/http";
import { requireCandidate } from "@/lib/session";

const MAX_NOTES = 3;
const Create = z.object({
  text: z.string().trim().min(1).max(600),
  url: z.url({ protocol: /^https?$/ }).max(500),
});
const Out = z.object({ id: z.string(), text: z.string(), url: z.string() });

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req: Request, ctx: Ctx) => {
  const candidate = await requireCandidate();
  const founderId = uuidParam((await ctx.params).id);
  const body = await readJson(req, Create);
  const db = await getDb();
  const [f] = await db.select({ id: schema.founder.id }).from(schema.founder).where(eq(schema.founder.id, founderId));
  if (!f) throw notFound();
  const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.founderNote)
    .where(and(eq(schema.founderNote.candidateId, candidate.id), eq(schema.founderNote.founderId, founderId)));
  if ((count?.n ?? 0) >= MAX_NOTES) throw new HttpError(409, `You can keep up to ${MAX_NOTES} notes for one founder. Remove one first.`, "too_many");
  const [row] = await db.insert(schema.founderNote).values({ candidateId: candidate.id, founderId, text: body.text.replace(/\s+/g, " "), url: body.url }).returning();
  return json(Out, row!, { status: 201 });
});

export const DELETE = route(async (req: Request, ctx: Ctx) => {
  const candidate = await requireCandidate();
  const founderId = uuidParam((await ctx.params).id);
  const { noteId } = await readJson(req, z.object({ noteId: z.uuid() }));
  const db = await getDb();
  const gone = await db.delete(schema.founderNote)
    .where(and(eq(schema.founderNote.id, noteId), eq(schema.founderNote.founderId, founderId), eq(schema.founderNote.candidateId, candidate.id)))
    .returning({ id: schema.founderNote.id });
  if (gone.length === 0) throw notFound();
  // A draft must not keep citing a note that is gone.
  const [o] = await db.select().from(schema.outreach)
    .where(and(eq(schema.outreach.candidateId, candidate.id), eq(schema.outreach.founderId, founderId)));
  const id = noteFactId(noteId);
  if (o && (o.status === "draft" || o.status === "scheduled") && o.sentences.some((s) => s.factIds.includes(id))) {
    await saveDraft(candidate, o.id, { sentences: o.sentences.map((s) => ({ text: s.text, kind: s.kind, factIds: s.factIds.filter((x) => x !== id) })) });
  }
  return json(z.object({ id: z.string() }), { id: noteId });
});
