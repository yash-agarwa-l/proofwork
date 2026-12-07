import { getUsage, UsageSummary } from "@/lib/costs/usage";
import { json, route } from "@/lib/http";
import { requireCandidate } from "@/lib/session";

export const GET = route(async () => json(UsageSummary, await getUsage((await requireCandidate()).id)));
