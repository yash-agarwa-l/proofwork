import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { proofUrl } from "@/lib/tracking/proof-page";
import { linkedin, x } from "@/lib/variants";
import { loadDraft } from "@/lib/compose/service";
import { getEnv } from "@/lib/env";
import { HttpError } from "@/lib/http";
import { isOwner, requireCandidatePage } from "@/lib/session";
import { ReviewClient, type SendMode } from "./review-client";

export const metadata: Metadata = { title: "Review email" };
export const dynamic = "force-dynamic";

function sendMode(): SendMode {
  try {
    const env = getEnv();
    return { demo: env.DEMO_MODE, transport: env.MAIL_TRANSPORT };
  } catch {
    return { demo: true, transport: "simulated" };
  }
}

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const candidate = await requireCandidatePage();
  const { id } = await params;
  const draft = await loadDraft(candidate, id).catch((e) => {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  });
  const db = await getDb();
  const [f] = await db.select({ linkedinUrl: schema.founder.linkedinUrl, xHandle: schema.founder.xHandle }).from(schema.founder).where(eq(schema.founder.id, draft.founderId));
  let link: string | null = null;
  try { link = draft.proofSlug ? proofUrl(draft.proofSlug) : null; } catch { link = null; }
  return <ReviewClient initial={draft} mode={sendMode()} owner={await isOwner()} proofLink={link} profiles={{ linkedin: linkedin(f?.linkedinUrl), x: x(f?.xHandle) }} />;
}
