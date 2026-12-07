import { z } from "zod";
import { regenerate } from "@/lib/compose/service";
import { OutreachDraft } from "@/lib/contracts";
import { json, readJson, route, uuidParam } from "@/lib/http";
import { requireCandidate } from "@/lib/session";

const Body = z.object({ sentenceIndex: z.number().int().min(0).optional() });

export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const candidate = await requireCandidate();
  const id = uuidParam((await ctx.params).id);
  const { sentenceIndex } = await readJson(req, Body);
  return json(OutreachDraft, await regenerate(candidate, id, sentenceIndex));
});
