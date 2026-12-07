import { z } from "zod";
import { createFollowUp, getFollowUps, saveFollowUp } from "@/lib/followup/service";
import { readJson, route, uuidParam } from "@/lib/http";
import { requireCandidate } from "@/lib/session";
import { NextResponse } from "next/server";

type Ctx = { params: Promise<{ id: string }> };
const ser = (v: unknown) => JSON.parse(JSON.stringify(v));

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const candidate = await requireCandidate();
  return NextResponse.json(ser(await getFollowUps(candidate, uuidParam((await ctx.params).id))));
});

const Create = z.object({ manualText: z.string().trim().min(1).max(400).optional() });
export const POST = route(async (req: Request, ctx: Ctx) => {
  const candidate = await requireCandidate();
  const body = await readJson(req, Create);
  return NextResponse.json(ser(await createFollowUp(candidate, uuidParam((await ctx.params).id), body)), { status: 201 });
});

const Save = z.object({ number: z.number().int().min(1).max(2), texts: z.array(z.string().max(800)).min(1).max(8) });
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const candidate = await requireCandidate();
  const body = await readJson(req, Save);
  return NextResponse.json(ser(await saveFollowUp(candidate, uuidParam((await ctx.params).id), body.number, body.texts)));
});
