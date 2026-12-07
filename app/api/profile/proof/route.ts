import { ProofItemInput } from "@/lib/contracts";
import { json, readJson, route } from "@/lib/http";
import { ProofDto, toProofDto } from "@/lib/intake/schemas";
import { createProof } from "@/lib/intake/service";
import { requireCandidate } from "@/lib/session";

export const runtime = "nodejs";

/** Saves the item, then checks the link. An unreachable link still saves, with `verified: false` and a warning. */
export const POST = route(async (req: Request) => {
  const candidate = await requireCandidate();
  const input = await readJson(req, ProofItemInput);
  const { item, warning } = await createProof(candidate.id, input);
  return json(ProofDto, toProofDto(item, warning), { status: 201 });
});
