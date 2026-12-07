import { Goals } from "@/lib/contracts";
import { json, readJson, route } from "@/lib/http";
import { saveGoals } from "@/lib/intake/service";
import { requireCandidate } from "@/lib/session";

export const PUT = route(async (req: Request) => {
  const candidate = await requireCandidate();
  const goals = await readJson(req, Goals);
  const row = await saveGoals(candidate.id, goals);
  return json(Goals, row.goals ?? goals);
});
