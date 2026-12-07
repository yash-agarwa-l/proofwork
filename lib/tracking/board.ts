import { and, desc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { OutreachStatus } from "@/lib/contracts";
import { STATUS_LABEL } from "@/lib/labels";
import { proofUrl } from "./proof-page";

export const GROUPS: Array<{ id: OutreachStatus; title: string }> = [
  { id: "draft", title: "Draft" }, { id: "scheduled", title: "Scheduled" }, { id: "sent", title: "Sent" }, { id: "viewed", title: "Viewed" },
  { id: "replied", title: "Replied" }, { id: "meeting", title: "Meeting" }, { id: "no_reply", title: "No reply" },
  { id: "declined", title: "Declined" }, { id: "bounced", title: "Bounced" },
];

/** A `sending` row is shown with the sent ones. */
export const groupOf = (s: OutreachStatus): OutreachStatus => (s === "sending" ? "sent" : s);

export function nextStep(status: OutreachStatus, views: number): string {
  switch (status) {
    case "draft": return "Review it, then send.";
    case "scheduled": return "It will send at the time you chose.";
    case "sending": return "Sending now. Check back in a minute.";
    case "sent": return views > 0 ? "They looked at your page. Wait for a reply." : "Wait for a reply. Nobody has opened your page yet.";
    case "viewed": return "They looked at your page. Follow up only if you have something new to share.";
    case "replied": return "Answer them and suggest a time to talk.";
    case "meeting": return "Prepare for the conversation.";
    case "no_reply": return "Leave it, or follow up once if you have something new.";
    case "declined": return "Thank them and move on. Do not write again.";
    case "bounced": return "The address did not work. Do not resend until you have checked it.";
  }
}

export interface BoardRow {
  id: string;
  status: OutreachStatus;
  founderName: string;
  startupName: string;
  sentAt: Date | null;
  createdAt: Date;
  sentVia: string | null;
  realViews: number;
  lastViewAt: Date | null;
  notes: string | null;
  proof: { slug: string; url: string; revoked: boolean; expired: boolean } | null;
}

const IST = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
export const formatIst = (d: Date) => `${IST.format(d)} IST`;

export function lastEvent(r: Pick<BoardRow, "status" | "sentAt" | "createdAt" | "lastViewAt" | "realViews">): string {
  if (r.lastViewAt && ["viewed", "sent"].includes(r.status)) return `Page viewed, ${formatIst(r.lastViewAt)}`;
  if (r.sentAt && r.status !== "draft") return `${r.status === "sent" || r.status === "sending" ? "Sent" : STATUS_LABEL[r.status]}, ${formatIst(r.sentAt)}`;
  return `Draft started, ${formatIst(r.createdAt)}`;
}

export function summarize(rows: Pick<BoardRow, "status" | "realViews">[]) {
  return {
    sent: rows.filter((r) => !["draft", "scheduled", "sending"].includes(r.status)).length,
    viewed: rows.filter((r) => r.realViews > 0).length,
    replied: rows.filter((r) => r.status === "replied" || r.status === "meeting").length,
  };
}

export async function loadBoardRows(candidateId: string, now = new Date()): Promise<BoardRow[]> {
  const db = await getDb();
  const views = db.select({
    pageId: schema.proofView.proofPageId,
    n: sql<number>`count(*)::int`.as("n"),
    last: sql<Date | null>`max(${schema.proofView.ts})`.as("last"),
  }).from(schema.proofView).where(eq(schema.proofView.isReal, true)).groupBy(schema.proofView.proofPageId).as("v");
  const rows = await db.select({
    o: schema.outreach, founderName: schema.founder.fullName, startupName: schema.startup.name,
    page: schema.proofPage, n: views.n, last: views.last,
  }).from(schema.outreach)
    .innerJoin(schema.founder, eq(schema.founder.id, schema.outreach.founderId))
    .innerJoin(schema.startup, eq(schema.startup.id, schema.founder.startupId))
    .leftJoin(schema.proofPage, eq(schema.proofPage.outreachId, schema.outreach.id))
    .leftJoin(views, eq(views.pageId, schema.proofPage.id))
    .where(and(eq(schema.outreach.candidateId, candidateId)))
    .orderBy(desc(schema.outreach.createdAt));
  return rows.map((r) => ({
    id: r.o.id, status: r.o.status, founderName: r.founderName, startupName: r.startupName,
    sentAt: r.o.sentAt, createdAt: r.o.createdAt, sentVia: r.o.sentVia, notes: r.o.notes,
    realViews: r.n ?? 0, lastViewAt: r.last ? new Date(r.last) : null,
    proof: r.page ? { slug: r.page.slug, url: proofUrl(r.page.slug), revoked: r.page.revoked, expired: r.page.expiresAt.getTime() <= now.getTime() } : null,
  }));
}
