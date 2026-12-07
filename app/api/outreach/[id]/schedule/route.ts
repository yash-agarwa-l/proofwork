import { NextResponse } from "next/server";
import { z } from "zod";
import { OutreachDraft } from "@/lib/contracts";
import { json, readJson, route, uuidParam } from "@/lib/http";
import { GateError } from "@/lib/mail/gates";
import { scheduleOutreach, unscheduleOutreach } from "@/lib/schedule/service";
import { requireCandidate } from "@/lib/session";

const Body = z.object({ confirmRisk: z.boolean().optional() });
type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req: Request, ctx: Ctx) => {
  const candidate = await requireCandidate();
  const id = uuidParam((await ctx.params).id);
  const body = await readJson(req, Body.default({}));
  try {
    return json(OutreachDraft, await scheduleOutreach(candidate, id, { confirmRisk: body.confirmRisk }));
  } catch (e) {
    if (e instanceof GateError && e.problems) return NextResponse.json({ error: e.message, code: e.code, problems: e.problems }, { status: e.status });
    throw e;
  }
});

export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  const candidate = await requireCandidate();
  const id = uuidParam((await ctx.params).id);
  return json(OutreachDraft, await unscheduleOutreach(candidate, id));
});
