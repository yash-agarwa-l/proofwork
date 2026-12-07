import { NextResponse } from "next/server";
import { json, readJson, route, uuidParam } from "@/lib/http";
import { ProofDto, ProofPatch, toProofDto } from "@/lib/intake/schemas";
import { deleteProof, updateProof } from "@/lib/intake/service";
import { requireCandidate } from "@/lib/session";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const candidate = await requireCandidate();
  const id = uuidParam((await params).id);
  const patch = await readJson(req, ProofPatch);
  const { item, warning } = await updateProof(candidate.id, id, patch);
  return json(ProofDto, toProofDto(item, warning));
});

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const candidate = await requireCandidate();
  await deleteProof(candidate.id, uuidParam((await params).id));
  return NextResponse.json({ ok: true });
});
