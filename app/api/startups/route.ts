import { json, route } from "@/lib/http";
import { listStartups, StartupFilters, StartupList } from "@/app/data/queries";

export const GET = route(async (req: Request) => {
  const params = new URL(req.url).searchParams;
  const filters = StartupFilters.parse({ sector: params.get("sector"), stage: params.get("stage"), city: params.get("city") });
  return json(StartupList, await listStartups(filters));
});
