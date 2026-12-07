import { z } from "zod";
import { json, readJson, route, uuidParam } from "@/lib/http";
import { requireCandidate } from "@/lib/session";
import { setFeedback } from "@/lib/matching/service";

const Body = z.object({ founderId: z.string(), feedback: z.enum(["up", "down"]).nullable() });

export const PUT = route(async (req: Request) => {
  const c = await requireCandidate();
  const b = await readJson(req, Body);
  await setFeedback(c.id, uuidParam(b.founderId), b.feedback);
  return json(Body, b);
});
