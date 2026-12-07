import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { FactConfirm, FactDto, toFactDto } from "@/lib/intake/schemas";
import { confirmFacts } from "@/lib/intake/service";
import { requireCandidate } from "@/lib/session";

/** Confirms the listed facts, or all of them. Ids that belong to someone else are ignored. */
export const POST = route(async (req: Request) => {
  const candidate = await requireCandidate();
  const which = await readJson(req, FactConfirm);
  const rows = await confirmFacts(candidate.id, which);
  return json(z.object({ facts: z.array(FactDto) }), { facts: rows.map(toFactDto) });
});
