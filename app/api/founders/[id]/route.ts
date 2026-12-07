import { json, route, uuidParam } from "@/lib/http";
import { FounderResponse } from "@/lib/matching/schemas";
import { getFounderProfile } from "@/lib/matching/service";
import { requireCandidate } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const candidate = await requireCandidate();
  const id = uuidParam((await ctx.params).id);
  return json(FounderResponse, await getFounderProfile(candidate, id));
});
