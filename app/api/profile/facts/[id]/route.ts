import { NextResponse } from "next/server";
import { json, readJson, route, uuidParam } from "@/lib/http";
import { FactDto, FactPatch, toFactDto } from "@/lib/intake/schemas";
import { deleteFact, updateFact } from "@/lib/intake/service";
import { requireCandidate } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const candidate = await requireCandidate();
  const id = uuidParam((await params).id);
  const patch = await readJson(req, FactPatch);
  return json(FactDto, toFactDto(await updateFact(candidate.id, id, patch)));
});

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const candidate = await requireCandidate();
  await deleteFact(candidate.id, uuidParam((await params).id));
  return NextResponse.json({ ok: true });
});
