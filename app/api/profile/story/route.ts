import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { json, readJson, route } from "@/lib/http";
import { listFacts, listProof } from "@/lib/intake/service";
import { assertStory, draftStory, storySources } from "@/lib/intake/story";
import { requireCandidate } from "@/lib/session";

const Out = z.object({ text: z.string() });

/** Drafts a story line from confirmed facts and verified proof. Nothing is saved until PUT. */
export const POST = route(async (req: Request) => {
  void req;
  const c = await requireCandidate();
  const d = await draftStory(c, await listFacts(c.id), await listProof(c.id));
  return json(Out.extend({ usedFallback: z.boolean() }), { text: d.text, usedFallback: d.usedFallback });
});

/** Saves an edited story line only if every name and number in it is supported. Empty text clears it. */
export const PUT = route(async (req: Request) => {
  const c = await requireCandidate();
  const { text } = await readJson(req, z.object({ text: z.string().trim().max(1000) }));
  if (text) assertStory(text, storySources(await listFacts(c.id), await listProof(c.id)), c);
  const db = await getDb();
  await db.update(schema.candidate).set({ storyLine: text || null }).where(eq(schema.candidate.id, c.id));
  return json(Out, { text });
});
