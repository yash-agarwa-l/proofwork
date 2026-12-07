import { json, route } from "@/lib/http";
import { MatchesResponse } from "@/lib/matching/schemas";
import { getMatchBoard } from "@/lib/matching/service";
import { requireCandidate } from "@/lib/session";

/** Recomputes with the saved weights and stores the result. */
export const POST = route(async () => {
  const candidate = await requireCandidate();
  const { matches, today, weights, hasFacts, cards, refs, feedback } = await getMatchBoard(candidate);
  return json(MatchesResponse, { matches, today, weights, hasFacts, cards, refs, feedback });
});
