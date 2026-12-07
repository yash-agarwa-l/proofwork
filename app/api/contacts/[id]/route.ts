import { z } from "zod";
import { json, route, uuidParam } from "@/lib/http";
import { requireCandidate } from "@/lib/session";
import { deleteContact } from "@/lib/warmpath/service";

export const DELETE = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const c = await requireCandidate();
  await deleteContact(c.id, uuidParam((await ctx.params).id));
  return json(z.object({ ok: z.boolean() }), { ok: true });
});
