import { json, readJson, route } from "@/lib/http";
import { FactCreate, FactDto, toFactDto } from "@/lib/intake/schemas";
import { createFact } from "@/lib/intake/service";
import { requireCandidate } from "@/lib/session";

export const POST = route(async (req: Request) => {
  const candidate = await requireCandidate();
  const input = await readJson(req, FactCreate);
  return json(FactDto, toFactDto(await createFact(candidate.id, input)), { status: 201 });
});
