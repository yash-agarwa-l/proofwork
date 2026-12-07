import { NextResponse } from "next/server";
import { z } from "zod";
import { OutreachDraft } from "@/lib/contracts";
import { json, readJson, route, uuidParam } from "@/lib/http";
import { GateError } from "@/lib/mail/gates";
import { sendOutreach } from "@/lib/mail/service";
import { requireCandidate } from "@/lib/session";

const Body = z.object({ confirmRisk: z.boolean().optional() });

export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const candidate = await requireCandidate();
  const id = uuidParam((await ctx.params).id);
  const body = await readJson(req, Body.default({}));
  try {
    const { draft, note } = await sendOutreach(candidate, id, { confirmRisk: body.confirmRisk });
    return json(OutreachDraft, draft, note ? { headers: { "x-send-note": note } } : undefined);
  } catch (e) {
    if (e instanceof GateError && e.problems) return NextResponse.json({ error: e.message, code: e.code, problems: e.problems }, { status: e.status });
    throw e;
  }
});
