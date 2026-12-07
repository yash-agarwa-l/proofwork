import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { Card, PageHeader } from "@/components/ui";
import { getDb, schema } from "@/db/client";
import { requireCandidatePage } from "@/lib/session";

export const metadata: Metadata = { title: "Review drafts" };
export const dynamic = "force-dynamic";

export default async function ReviewIndex() {
  const candidate = await requireCandidatePage();
  const db = await getDb();
  const rows = await db.select({ id: schema.outreach.id, founder: schema.founder.fullName, startup: schema.startup.name })
    .from(schema.outreach)
    .innerJoin(schema.founder, eq(schema.founder.id, schema.outreach.founderId))
    .innerJoin(schema.startup, eq(schema.startup.id, schema.founder.startupId))
    .where(and(eq(schema.outreach.candidateId, candidate.id), inArray(schema.outreach.status, ["draft", "scheduled"])))
    .orderBy(desc(schema.outreach.createdAt)).limit(30);
  if (rows.length === 0) redirect("/outreach");
  return (
    <div>
      <PageHeader title="Review drafts" description="Emails you have started but not sent." />
      <ul className="grid gap-3">
        {rows.map((r) => (
          <li key={r.id}>
            <Card className="flex items-center justify-between gap-4">
              <span><span className="font-medium">{r.founder}</span> <span className="text-muted">at {r.startup}</span></span>
              <Link href={`/review/${r.id}`} className="underline">Review</Link>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
