import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { MatchReason, Signal } from "@/lib/contracts";
import { SIGNAL_LABEL } from "@/lib/labels";
import type { BoardRow } from "./board";

export const MIN_FOR_RATES = 10;

export interface Funnel {
  sent: number;
  viewed: number;
  replied: number;
  enoughData: boolean;
  /** Percent, rounded; null with too little data. */
  viewRate: number | null;
  replyRate: number | null;
  bySignal: Array<{ signal: Signal; label: string; sent: number; replied: number; rate: number | null }>;
}

const pct = (n: number, d: number) => (d === 0 ? null : Math.round((n / d) * 100));

/** The reason with the largest weight times value, which is what ranked the founder. */
export function strongestSignal(reasons: MatchReason[]): Signal | null {
  const top = [...reasons].sort((a, b) => b.weight * b.value - a.weight * a.value)[0];
  return top && top.weight * top.value > 0 ? top.signal : null;
}

/** Pure. `rows` carry the strongest signal of each email. */
export function computeFunnel(rows: Array<Pick<BoardRow, "status" | "realViews"> & { signal: Signal | null }>): Funnel {
  const sentRows = rows.filter((r) => !["draft", "scheduled", "sending"].includes(r.status));
  const sent = sentRows.length;
  const viewed = sentRows.filter((r) => r.realViews > 0).length;
  const isReply = (r: { status: string }) => r.status === "replied" || r.status === "meeting";
  const replied = sentRows.filter(isReply).length;
  const enoughData = sent >= MIN_FOR_RATES;
  const groups = new Map<Signal, { sent: number; replied: number }>();
  for (const r of sentRows) {
    if (!r.signal) continue;
    const g = groups.get(r.signal) ?? { sent: 0, replied: 0 };
    g.sent++;
    if (isReply(r)) g.replied++;
    groups.set(r.signal, g);
  }
  const bySignal = [...groups].map(([signal, g]) => ({ signal, label: SIGNAL_LABEL[signal], ...g, rate: enoughData ? pct(g.replied, g.sent) : null }))
    .sort((a, b) => b.sent - a.sent || a.label.localeCompare(b.label));
  return { sent, viewed, replied, enoughData, viewRate: enoughData ? pct(viewed, sent) : null, replyRate: enoughData ? pct(replied, sent) : null, bySignal };
}

export async function signalsFor(candidateId: string): Promise<Map<string, Signal | null>> {
  const db = await getDb();
  const own = await db.select({ founderId: schema.match.founderId, components: schema.match.components }).from(schema.match).where(eq(schema.match.candidateId, candidateId));
  const byFounder = new Map(own.map((m) => [m.founderId, strongestSignal(m.components)]));
  const outs = await db.select({ id: schema.outreach.id, founderId: schema.outreach.founderId }).from(schema.outreach).where(eq(schema.outreach.candidateId, candidateId));
  return new Map(outs.map((o) => [o.id, byFounder.get(o.founderId) ?? null]));
}
