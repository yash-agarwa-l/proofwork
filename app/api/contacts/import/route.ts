import { z } from "zod";
import { HttpError, json, route } from "@/lib/http";
import { requireCandidate } from "@/lib/session";
import { MAX_BYTES } from "@/lib/warmpath/parse";
import { importContacts } from "@/lib/warmpath/service";

/** Multipart: `file`, and `save=true` to store. Without `save` it only previews. */
export const POST = route(async (req: Request) => {
  const c = await requireCandidate();
  const form = await req.formData().catch(() => { throw new HttpError(400, "Send a CSV file.", "no_file"); });
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Send a CSV file.", "no_file");
  if (file.size > MAX_BYTES) throw new HttpError(400, "That file is over 1 MB.", "too_big");
  const out = await importContacts(c.id, await file.text(), form.get("save") === "true");
  return json(z.object({
    added: z.number(), duplicates: z.number(), skipped: z.number(),
    sample: z.array(z.object({ name: z.string(), college: z.string().nullable(), company: z.string().nullable(), community: z.string().nullable() })),
  }), out);
});
