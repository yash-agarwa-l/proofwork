import { json, readJson, route } from "@/lib/http";
import { BasicsDto, BasicsInput } from "@/lib/intake/schemas";
import { basicsOf, saveBasics } from "@/lib/intake/service";
import { requireCandidate } from "@/lib/session";

export const PUT = route(async (req: Request) => {
  const candidate = await requireCandidate();
  const input = await readJson(req, BasicsInput);
  return json(BasicsDto, basicsOf(await saveBasics(candidate.id, input)));
});
