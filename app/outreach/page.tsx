import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHeader } from "@/components/ui";
import { buttonStyles } from "@/components/ui/button-styles";
import { cn } from "@/lib/utils";
import { requireCandidatePage } from "@/lib/session";
import type { OutreachStatus } from "@/lib/contracts";
import { formatIst, groupOf, lastEvent, loadBoardRows, nextStep } from "@/lib/tracking/board";
import { allowedTransitions } from "@/lib/tracking/status";
import { getDb } from "@/db/client";
import { followUpLine } from "@/lib/followup/text";
import { followUpState, loadForFollowUp } from "@/lib/followup/service";
import { computeFunnel, signalsFor } from "@/lib/tracking/funnel";
import { FunnelPanel } from "./funnel";
import { OutreachCard, type CardData } from "./card";

export const metadata: Metadata = { title: "Outreach" };
export const dynamic = "force-dynamic";

const COLUMNS: Array<{ id: string; title: string; statuses: OutreachStatus[]; empty: string }> = [
  { id: "to-send", title: "To send", statuses: ["draft", "scheduled"], empty: "Nothing waiting to go." },
  { id: "sent", title: "Sent", statuses: ["sent"], empty: "Nothing waiting on a view." },
  { id: "viewed", title: "Viewed", statuses: ["viewed"], empty: "No page has been opened yet." },
  { id: "replied", title: "Replied", statuses: ["replied", "meeting"], empty: "No replies yet." },
  { id: "closed", title: "Closed", statuses: ["no_reply", "declined", "bounced"], empty: "Nothing closed." },
];

export default async function OutreachPage() {
  const candidate = await requireCandidatePage();
  const rows = await loadBoardRows(candidate.id);
  const signals = await signalsFor(candidate.id);
  const funnel = computeFunnel(rows.map((r) => ({ status: r.status, realViews: r.realViews, signal: signals.get(r.id) ?? null })));
  const db = await getDb();
  const now = new Date();
  const lines = new Map<string, string>();
  const due = new Set<string>();
  for (const r of rows) {
    if (r.status !== "sent" && r.status !== "viewed") continue;
    const l = await loadForFollowUp(db, r.id, candidate.id);
    if (!l) continue;
    const state = followUpState(l, now);
    lines.set(r.id, followUpLine(state));
    if (state.kind === "ready" || state.kind === "drafted") due.add(r.id);
  }
  const cards: Array<CardData & { group: OutreachStatus }> = rows.map((r) => ({
    group: groupOf(r.status),
    id: r.id, status: r.status, founderName: r.founderName, startupName: r.startupName,
    sentAt: r.sentAt ? formatIst(r.sentAt) : null, simulated: r.sentVia === "simulated",
    lastEvent: lastEvent(r), realViews: r.realViews, nextStep: nextStep(r.status, r.realViews),
    notes: r.notes ?? "", followUp: lines.get(r.id) ?? null, followUpDue: due.has(r.id), options: allowedTransitions(r.status), proof: r.proof,
  }));
  return (
    <div>
      <PageHeader title="Outreach" description="Every email you have started, by where it stands."
        actions={rows.length > 0 ? <a download href="/api/outreach/export" className={cn(buttonStyles({ variant: "secondary" }))}>Download CSV</a> : undefined} />
      {rows.length === 0 ? (
        <Empty title="No emails yet" action={<Link href="/matches" className={buttonStyles()}>See my matches</Link>}>
          Each email you write lands here and moves from To send to Sent, Viewed and Replied as things happen. Pick a founder on Matches to write the first one.
        </Empty>
      ) : (
        <>
          <FunnelPanel funnel={funnel} />
          <div className="grid gap-8 lg:grid-cols-5 lg:items-start lg:gap-4">
            {COLUMNS.map((col) => {
              const inCol = cards.filter((c) => col.statuses.includes(c.group));
              return (
                <section key={col.id} aria-labelledby={`g-${col.id}`} className={cn("min-w-0", inCol.length === 0 && "hidden lg:block")}>
                  <h2 id={`g-${col.id}`} className="mb-3 flex items-baseline justify-between gap-2 border-b pb-2 text-lg font-semibold">
                    {col.title} <span className="font-mono text-[13px] font-normal text-muted">{inCol.length}</span>
                  </h2>
                  {inCol.length === 0 ? (
                    <p className="rounded-sm border border-dashed px-3 py-4 text-sm text-muted">{col.empty}</p>
                  ) : (
                    <ul className="grid gap-4">
                      {inCol.map((c) => <li key={c.id}><OutreachCard card={c} showStatus={col.statuses.length > 1} /></li>)}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
