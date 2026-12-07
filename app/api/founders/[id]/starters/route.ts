import { json, route, uuidParam } from "@/lib/http";
import { requireCandidate } from "@/lib/session";
import { getStarters, StartersResponse } from "@/lib/starters";

export const maxDuration = 60;

export const POST = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const candidate = await requireCandidate();
  return json(StartersResponse, await getStarters(candidate, uuidParam((await ctx.params).id)));
});
