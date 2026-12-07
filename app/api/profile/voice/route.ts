import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { HttpError, json, readJson, route } from "@/lib/http";
import { requireCandidate } from "@/lib/session";

/** 1 to 3 short messages, separated by a blank line. Empty text clears the sample. */
export const PUT = route(async (req: Request) => {
  const c = await requireCandidate();
  const { text } = await readJson(req, z.object({ text: z.string().trim().max(1500, "Keep it under 1500 characters.") }));
  if (text.split(/\n\s*\n/).filter((m) => m.trim()).length > 3) throw new HttpError(400, "Use at most 3 messages, separated by a blank line.", "voice_too_many");
  const db = await getDb();
  await db.update(schema.candidate).set({ voiceSample: text || null }).where(eq(schema.candidate.id, c.id));
  return json(z.object({ text: z.string() }), { text });
});
