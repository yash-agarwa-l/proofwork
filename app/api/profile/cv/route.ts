import { CvResponse, toFactDto } from "@/lib/intake/schemas";
import { basicsOf, importCv, listFacts } from "@/lib/intake/service";
import { cvError, MAX_CV_BYTES } from "@/lib/intake/errors";
import { json, route } from "@/lib/http";
import { requireCandidate } from "@/lib/session";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Multipart upload, field "file". Reads a PDF or Word CV and saves unconfirmed facts. */
export const POST = route(async (req: Request) => {
  const candidate = await requireCandidate();
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_CV_BYTES + 100_000) throw cvError(413, "file_too_large", "That file is over 4 MB. Use a smaller PDF or Word file.");
  const form = await req.formData().catch(() => { throw cvError(400, "wrong_type", "Send the CV as a form upload with the field name file."); });
  const file = form.get("file");
  if (!(file instanceof File)) throw cvError(400, "wrong_type", "Choose a PDF or Word file.");
  if (file.size > MAX_CV_BYTES) throw cvError(413, "file_too_large", "That file is over 4 MB. Use a smaller PDF or Word file.");
  const result = await importCv(candidate, new Uint8Array(await file.arrayBuffer()));
  return json(CvResponse, {
    facts: (await listFacts(candidate.id)).map(toFactDto),
    basics: basicsOf(result.candidate),
    usedFallback: result.usedFallback,
    added: result.added,
    dropped: result.dropped,
  });
});
