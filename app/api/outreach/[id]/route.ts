import { loadDraft, saveDraft, SaveInput } from "@/lib/compose/service";
import { OutreachDraft } from "@/lib/contracts";
import { json, readJson, route, uuidParam } from "@/lib/http";
import { requireCandidate } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const candidate = await requireCandidate();
  return json(OutreachDraft, await loadDraft(candidate, uuidParam((await ctx.params).id)));
});

export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const candidate = await requireCandidate();
  const id = uuidParam((await ctx.params).id);
  return json(OutreachDraft, await saveDraft(candidate, id, await readJson(req, SaveInput)));
});
