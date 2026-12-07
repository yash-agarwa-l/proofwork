import { NextResponse } from "next/server";
import { route, uuidParam } from "@/lib/http";
import { buildPrepBrief } from "@/lib/prep/service";
import { requireCandidate } from "@/lib/session";

export const GET = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const candidate = await requireCandidate();
  return NextResponse.json(await buildPrepBrief(candidate, uuidParam((await ctx.params).id)));
});
