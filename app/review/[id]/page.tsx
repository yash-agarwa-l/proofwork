import type { Metadata } from "next";
import { notFound } from "next/navigation";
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
  return <ReviewClient initial={draft} mode={sendMode()} owner={await isOwner()} />;
}
