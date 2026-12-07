import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, inArray } from "drizzle-orm";
import { PageHeader } from "@/components/ui";
import { getDb, schema } from "@/db/client";
import { requireCandidatePage } from "@/lib/session";
import { loadDraft } from "@/lib/compose/service";
import { buttonStyles } from "@/components/ui/button-styles";
import { EmptyState } from "@/components/ui";
import { blockingProblems } from "./[id]/logic";
import { Queue } from "./queue";

export const metadata: Metadata = { title: "Review drafts" };
export const dynamic = "force-dynamic";

export default async function ReviewIndex() {
  const candidate = await requireCandidatePage();
  const db = await getDb();
  const rows = await db.select({ id: schema.outreach.id, founder: schema.founder.fullName, startup: schema.startup.name, status: schema.outreach.status })
    .from(schema.outreach)
    .innerJoin(schema.founder, eq(schema.founder.id, schema.outreach.founderId))
    .innerJoin(schema.startup, eq(schema.startup.id, schema.founder.startupId))
    .where(and(eq(schema.outreach.candidateId, candidate.id), inArray(schema.outreach.status, ["draft", "scheduled"])))
    .orderBy(desc(schema.outreach.createdAt)).limit(30);
  const checked = await Promise.all(rows.map(async (r) => ({ ...r, problems: await loadDraft(candidate, r.id).then((d) => blockingProblems(d).length, () => null) })));
  if (checked.length === 0) {
    return (
      <div>
        <PageHeader title="Review drafts" />
        <EmptyState title="No drafts to review" action={<Link href="/matches" className={buttonStyles()}>Find a founder to write to</Link>}>
          Pick a founder from your matches and write an email. It waits here until you send it.
        </EmptyState>
      </div>
    );
  }
  return (
    <div>
      <PageHeader title="Review drafts" description="Emails you have started but not sent." />
      <Queue rows={checked} />
    </div>
  );
}
