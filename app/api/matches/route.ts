import { getMatchBoard } from "@/lib/matching/service";
import { json, route } from "@/lib/http";
import { MatchesResponse } from "@/lib/matching/schemas";
import { requireCandidate } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const candidate = await requireCandidate();
  const { matches, today, weights, hasFacts, cards, refs, feedback } = await getMatchBoard(candidate, { persist: false });
  return json(MatchesResponse, { matches, today, weights, hasFacts, cards, refs, feedback });
});
