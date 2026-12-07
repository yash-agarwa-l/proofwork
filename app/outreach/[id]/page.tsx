import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { PageHeader } from "@/components/ui";
import { followUpLine } from "@/lib/followup/text";
import { followUpState, getFollowUps, loadForFollowUp } from "@/lib/followup/service";
import { requireCandidatePage } from "@/lib/session";
import { FollowUpEditor } from "./editor";

export const metadata: Metadata = { title: "Follow-up" };
export const dynamic = "force-dynamic";

export default async function FollowUpPage({ params }: { params: Promise<{ id: string }> }) {
  const candidate = await requireCandidatePage();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const db = await getDb();
  const l = await loadForFollowUp(db, id, candidate.id);
  if (!l) notFound();
  const { drafts } = await getFollowUps(candidate, id);
  const state = followUpState(l, new Date());
  const canWrite = state.kind === "ready" || state.kind === "nothing_new" || state.kind === "waiting";
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={`Follow-up to ${l.founder.fullName}`} description={`${l.startup.name}. A follow-up goes out only when you have something new to say.`} />
      <p className="mb-6"><Link href="/outreach" className="inline-flex min-h-10 items-center text-sm underline underline-offset-4">Back to outreach</Link></p>
      <FollowUpEditor first={{ subject: l.row.subject, body: l.row.body }} outreachId={id} line={followUpLine(state)} canCreate={state.kind === "ready"} canWrite={canWrite} drafts={JSON.parse(JSON.stringify(drafts))} />
    </div>
  );
}
