import { z } from "zod";
import { OutreachDraft, OutreachMode } from "@/lib/contracts";
import { composeDraft } from "@/lib/compose/service";
import { json, readJson, route, uuidParam } from "@/lib/http";
import { requireCandidate } from "@/lib/session";

/** Starts the draft for a founder, or returns the one that already exists. */
export const POST = route(async (req: Request) => {
  const candidate = await requireCandidate();
  const { founderId, mode } = await readJson(req, z.object({ founderId: z.string(), mode: OutreachMode }));
  return json(OutreachDraft, await composeDraft(candidate, uuidParam(founderId), mode));
});
