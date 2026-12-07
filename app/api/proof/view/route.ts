import { z } from "zod";
import { HttpError, json, notFound, readJson, route } from "@/lib/http";
import { recordClick, recordRealView, ViewRejected, visitorFrom } from "@/lib/tracking/views";

const Body = z.object({
  slug: z.string().max(60),
  token: z.string().max(200).default(""),
  dwellMs: z.number().finite().optional(),
  /** Set for a click on a proof item. */
  clickedProofId: z.uuid().optional(),
});
const Out = z.object({ counted: z.boolean() });

export const POST = route(async (req: Request) => {
  const body = await readJson(req, Body);
  const visitor = visitorFrom(req.headers);
  try {
    const r = body.clickedProofId
      ? await recordClick(body.slug, body.token, body.clickedProofId, visitor)
      : await recordRealView(body.slug, body.token, body.dwellMs, visitor);
    if (!r.found) throw notFound();
    return json(Out, { counted: r.counted });
  } catch (e) {
    if (e instanceof ViewRejected) throw new HttpError(400, "Not counted.", "rejected");
    throw e;
  }
});
