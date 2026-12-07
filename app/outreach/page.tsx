import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHeader } from "@/components/ui";
import { buttonStyles } from "@/components/ui/button-styles";
import { cn } from "@/lib/utils";
import { requireCandidatePage } from "@/lib/session";
import { formatIst, GROUPS, groupOf, lastEvent, loadBoardRows, nextStep, summarize } from "@/lib/tracking/board";
import { allowedTransitions } from "@/lib/tracking/status";
import { getDb } from "@/db/client";
import { followUpLine } from "@/lib/followup/text";
import { followUpState, loadForFollowUp } from "@/lib/followup/service";
import { computeFunnel, signalsFor } from "@/lib/tracking/funnel";
import { FunnelPanel } from "./funnel";
import { OutreachCard, type CardData } from "./card";

export const metadata: Metadata = { title: "Outreach" };
export const dynamic = "force-dynamic";

export default async function OutreachPage() {
  const candidate = await requireCandidatePage();
  const rows = await loadBoardRows(candidate.id);
  const counts = summarize(rows);
  const signals = await signalsFor(candidate.id);
  const funnel = computeFunnel(rows.map((r) => ({ status: r.status, realViews: r.realViews, signal: signals.get(r.id) ?? null })));
  const db = await getDb();
  const now = new Date();
  const lines = new Map<string, string>();
  for (const r of rows) {
    if (r.status !== "sent" && r.status !== "viewed") continue;
    const l = await loadForFollowUp(db, r.id, candidate.id);
    if (l) lines.set(r.id, followUpLine(followUpState(l, now)));
  }
  const cards: Array<CardData & { group: string }> = rows.map((r) => ({
    group: groupOf(r.status),
    id: r.id, status: r.status, founderName: r.founderName, startupName: r.startupName,
    sentAt: r.sentAt ? formatIst(r.sentAt) : null, simulated: r.sentVia === "simulated",
    lastEvent: lastEvent(r), realViews: r.realViews, nextStep: nextStep(r.status, r.realViews),
    notes: r.notes ?? "", followUp: lines.get(r.id) ?? null, options: allowedTransitions(r.status), proof: r.proof,
  }));
  return (
    <div>
      <PageHeader title="Outreach" description="Every email you have started, grouped by where it stands."
        actions={rows.length > 0 ? <a download href="/api/outreach/export" className={cn(buttonStyles({ variant: "secondary" }))}>Download CSV</a> : undefined} />
      {rows.length === 0 ? (
        <Empty title="No emails yet">
          Pick a founder on <Link href="/matches" className="underline">Matches</Link> and write the first one.
        </Empty>
      ) : (
        <>
          <FunnelPanel funnel={funnel} />
          <dl className="mb-8 grid max-w-md grid-cols-3 gap-3">
            {([["Sent", counts.sent], ["Viewed", counts.viewed], ["Replied", counts.replied]] as const).map(([label, n]) => (
              <div key={label} className="rounded-lg border bg-surface p-4">
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="text-2xl font-semibold">{n}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-10">
            {GROUPS.map((g) => {
              const inGroup = cards.filter((c) => c.group === g.id);
              if (inGroup.length === 0) return null;
              return (
                <section key={g.id} aria-labelledby={`g-${g.id}`}>
                  <h2 id={`g-${g.id}`} className="mb-3 text-lg font-semibold">{g.title} <span className="font-normal text-muted">({inGroup.length})</span></h2>
                  <ul className="grid gap-4 lg:grid-cols-2">
                    {inGroup.map((c) => <li key={c.id}><OutreachCard card={c} /></li>)}
                  </ul>
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
