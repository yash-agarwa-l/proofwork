import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { importGithub } from "@/lib/intake/github";
import { ProofDto, toProofDto } from "@/lib/intake/schemas";
import { listProof } from "@/lib/intake/service";
import { requireCandidate } from "@/lib/session";

export const runtime = "nodejs";
const Out = z.object({ items: z.array(ProofDto), created: z.number(), updated: z.number(), partial: z.string().nullable() });

export const POST = route(async (req: Request) => {
  const candidate = await requireCandidate();
  const { username } = await readJson(req, z.object({ username: z.string().trim().min(1).max(60) }));
  const r = await importGithub(candidate.id, username);
  return json(Out, { ...r, items: (await listProof(candidate.id)).map((p) => toProofDto(p)) });
});
