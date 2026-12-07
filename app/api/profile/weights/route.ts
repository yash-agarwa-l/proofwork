import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { Weights } from "@/lib/contracts";
import { json, readJson, route } from "@/lib/http";
import { requireCandidate } from "@/lib/session";

export const PUT = route(async (req: Request) => {
  const candidate = await requireCandidate();
  const weights = await readJson(req, Weights);
  const db = await getDb();
  await db.update(schema.candidate).set({ weights }).where(eq(schema.candidate.id, candidate.id));
  return json(Weights, weights);
});
