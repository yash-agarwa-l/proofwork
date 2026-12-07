import { NextResponse } from "next/server";
import { z } from "zod";
import { sendFollowUp } from "@/lib/followup/send";
import { readJson, route, uuidParam } from "@/lib/http";
import { requireCandidate } from "@/lib/session";
import { GateError } from "@/lib/mail/gates";

const Body = z.object({ number: z.number().int().min(1).max(2), confirmRisk: z.boolean().optional() });

export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const candidate = await requireCandidate();
  const body = await readJson(req, Body);
  try {
    const r = await sendFollowUp(candidate, uuidParam((await ctx.params).id), body.number, { confirmRisk: body.confirmRisk });
    return NextResponse.json(JSON.parse(JSON.stringify(r)));
  } catch (e) {
    if (e instanceof GateError && e.problems) return NextResponse.json({ error: e.message, code: e.code, problems: e.problems }, { status: e.status });
    throw e;
  }
});
