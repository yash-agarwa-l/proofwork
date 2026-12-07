import { createHash } from "node:crypto";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { getEnv } from "@/lib/env";
import { SIMULATED_INBOX, isValidAddress } from "@/lib/mail/send";
import { classifyReply, snippetOf, type ReplyClass } from "./classify";
import { openImapMailbox } from "./imap";
import type { MailboxClient, RawMessage } from "./types";

const LOOKBACK_MS = 45 * 24 * 60 * 60 * 1000;
const MAX_IDS = 100;
/** A reply can only arrive for an email that is still waiting for one. */
const WAITING = ["sent", "viewed", "no_reply"] as const;
const BOUNCE_SENDERS = ["mailer-daemon", "postmaster"];
const LAST_BOUNCE_KEY = "mailbox:last_bounce_check";

export interface MailboxResult { active: boolean; searched: number; replies: number; bounces: number }

interface Sent { outreachId: string; messageId: string; sentAt: Date }

const bare = (id: string) => id.trim().replace(/^<|>$/g, "");
const seenKey = (kind: string, id: string) => `mailbox:seen:${kind}:${createHash("sha256").update(id).digest("hex").slice(0, 32)}`;

/** Marks a message as handled. False when it was already handled. */
async function markSeen(kind: string, id: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.insert(schema.appState).values({ key: seenKey(kind, id), value: { at: new Date().toISOString() } })
    .onConflictDoNothing().returning({ key: schema.appState.key });
  return rows.length > 0;
}
async function alreadySeen(kind: string, id: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.select({ key: schema.appState.key }).from(schema.appState).where(eq(schema.appState.key, seenKey(kind, id)));
  return rows.length > 0;
}

/** Message-IDs of real (not simulated) sends in the last 45 days, for emails still waiting. */
async function recentSent(now: Date): Promise<Sent[]> {
  const db = await getDb();
  const since = new Date(now.getTime() - LOOKBACK_MS);
  const own = await db.select({ outreachId: schema.outreach.id, messageId: schema.outreach.messageId, sentAt: schema.outreach.sentAt })
    .from(schema.outreach)
    .where(and(eq(schema.outreach.sentVia, "gmail"), inArray(schema.outreach.status, [...WAITING]), gte(schema.outreach.sentAt, since)));
  const follow = await db.select({ outreachId: schema.followUp.outreachId, messageId: schema.followUp.messageId, sentAt: schema.followUp.sentAt })
    .from(schema.followUp).innerJoin(schema.outreach, eq(schema.outreach.id, schema.followUp.outreachId))
    .where(and(eq(schema.followUp.sentVia, "gmail"), eq(schema.followUp.status, "sent"), gte(schema.followUp.sentAt, since), inArray(schema.outreach.status, [...WAITING])));
  const out: Sent[] = [];
  for (const r of [...own, ...follow]) if (r.messageId && r.sentAt) out.push({ outreachId: r.outreachId, messageId: r.messageId, sentAt: r.sentAt });
  return out.slice(0, MAX_IDS);
}

/** Addresses that must never be suppressed because of a reply: ours, or the demo inbox. */
function ownAddresses(candidateEmail: string | null): Set<string> {
  const env = getEnv();
  return new Set([SIMULATED_INBOX, env.GMAIL_USER, candidateEmail, ...env.SEND_ALLOWLIST].flatMap((a) => (a ? [a.trim().toLowerCase()] : [])));
}

async function applyReply(outreachId: string, cls: ReplyClass, snippet: string): Promise<void> {
  const db = await getDb();
  const [row] = await db.select({ toAddress: schema.outreach.toAddress, candidateId: schema.outreach.candidateId }).from(schema.outreach).where(eq(schema.outreach.id, outreachId));
  if (!row) return;
  const o = schema.outreach;
  if (cls === "auto_reply") {
    // Recorded, nothing else changes. A real reply that came first is not overwritten.
    await db.update(o).set({ replyClass: "auto_reply", replySnippet: snippet }).where(and(eq(o.id, outreachId), sql`${o.replyClass} is null`));
    return;
  }
  const classOpen = sql`(${o.replyClass} is null or ${o.replyClass} = 'auto_reply')`;
  if (cls === "not_interested") {
    await db.update(o).set({ status: "declined", replyClass: cls, replySnippet: snippet })
      .where(and(eq(o.id, outreachId), inArray(o.status, [...WAITING, "replied"]), classOpen));
    const to = row.toAddress?.trim().toLowerCase();
    if (to && isValidAddress(to)) {
      const [cand] = await db.select({ email: schema.candidate.email }).from(schema.candidate).where(eq(schema.candidate.id, row.candidateId));
      if (!ownAddresses(cand?.email ?? null).has(to)) {
        await db.insert(schema.suppression).values({ value: to, kind: "email", reason: "Asked not to be contacted" }).onConflictDoNothing();
      }
    }
    return;
  }
  await db.update(o).set({ status: "replied", replyClass: cls, replySnippet: snippet })
    .where(and(eq(o.id, outreachId), inArray(o.status, [...WAITING]), classOpen));
}

async function applyBounce(outreachId: string): Promise<boolean> {
  const db = await getDb();
  const o = schema.outreach;
  const [row] = await db.select().from(o).where(eq(o.id, outreachId));
  if (!row) return false;
  const done = await db.update(o).set({ status: "bounced" }).where(and(eq(o.id, outreachId), inArray(o.status, [...WAITING]))).returning({ id: o.id });
  if (done.length === 0) return false;
  // In demo mode the message went to the demo inbox, so the founder's address says nothing about it.
  const delivered = row.sentMessage?.to?.trim().toLowerCase();
  const intended = row.toAddress?.trim().toLowerCase();
  if (intended && delivered === intended) {
    await db.update(schema.emailCandidate).set({ class: "invalid", confidence: 0 })
      .where(and(eq(schema.emailCandidate.founderId, row.founderId), sql`lower(${schema.emailCandidate.address}) = ${intended}`));
  } else {
    await db.update(o).set({ notes: [row.notes, "A bounce came back for the demo copy. The founder's address was not marked."].filter(Boolean).join("\n") }).where(eq(o.id, outreachId));
  }
  return true;
}

/** In demo mode our own follow-up arrives in this inbox, threaded like a reply. It is not one. */
async function isOurs(messageId: string | null): Promise<boolean> {
  if (!messageId) return false;
  const ids = [bare(messageId), `<${bare(messageId)}>`];
  const db = await getDb();
  const [a] = await db.select({ id: schema.outreach.id }).from(schema.outreach).where(inArray(schema.outreach.messageId, ids)).limit(1);
  if (a) return true;
  const [b] = await db.select({ id: schema.followUp.id }).from(schema.followUp).where(inArray(schema.followUp.messageId, ids)).limit(1);
  return Boolean(b);
}

const fromSelf = (m: RawMessage) => {
  const env = getEnv();
  return !env.DEMO_MODE && !!env.GMAIL_USER && m.from.toLowerCase() === env.GMAIL_USER.toLowerCase();
};

async function detectReplies(client: MailboxClient, sent: Sent[], res: MailboxResult) {
  for (const s of sent) {
    const id = bare(s.messageId);
    const uids = new Set<number>();
    for (const name of ["In-Reply-To", "References"]) {
      res.searched++;
      for (const u of await client.search({ header: { name, value: id }, since: s.sentAt })) uids.add(u);
    }
    for (const uid of [...uids].slice(0, 5)) {
      const m = await client.fetch(uid);
      if (!m) continue;
      const key = m.messageId ?? `${id}:${uid}`;
      if (await alreadySeen("reply", key) || fromSelf(m) || await isOurs(m.messageId)) continue;
      const cls = await classifyReply(m);
      await applyReply(s.outreachId, cls, snippetOf(m.text));
      await markSeen("reply", key);
      res.replies++;
    }
  }
}

async function detectBounces(client: MailboxClient, sent: Sent[], now: Date, res: MailboxResult) {
  const db = await getDb();
  const [state] = await db.select().from(schema.appState).where(eq(schema.appState.key, LAST_BOUNCE_KEY));
  const last = typeof (state?.value as { at?: unknown } | undefined)?.at === "string" ? new Date((state!.value as { at: string }).at) : null;
  const floor = new Date(now.getTime() - LOOKBACK_MS);
  const since = last && last > floor ? last : floor;
  for (const s of sent) {
    const id = bare(s.messageId);
    for (const sender of BOUNCE_SENDERS) {
      res.searched++;
      for (const uid of (await client.search({ from: sender, contains: id, since })).slice(0, 3)) {
        const m = await client.fetch(uid);
        // Accept it only if it really mentions one of our messages.
        if (!m || !`${m.text}\n${Object.values(m.headers).join("\n")}`.includes(id)) continue;
        const key = m.messageId ?? `${id}:bounce:${uid}`;
        if (await alreadySeen("bounce", key)) continue;
        if (await applyBounce(s.outreachId)) res.bounces++;
        await markSeen("bounce", key);
      }
    }
  }
  // Go back a day next time, because a search by date is only exact to the day.
  const next = { at: new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString() };
  await db.insert(schema.appState).values({ key: LAST_BOUNCE_KEY, value: next })
    .onConflictDoUpdate({ target: schema.appState.key, set: { value: next, updatedAt: new Date() } });
}

/** Looks for replies and bounces to our real sends. Does nothing unless Gmail is the transport. */
export async function checkMailbox(opts: { client?: MailboxClient; now?: Date } = {}): Promise<MailboxResult> {
  const res: MailboxResult = { active: false, searched: 0, replies: 0, bounces: 0 };
  const env = getEnv();
  if (!opts.client && !(env.MAIL_TRANSPORT === "gmail" && env.GMAIL_USER && env.GMAIL_APP_PASSWORD)) return res;
  const now = opts.now ?? new Date();
  const sent = await recentSent(now);
  res.active = true;
  if (sent.length === 0) return res;
  const client = opts.client ?? (await openImapMailbox());
  try {
    await detectReplies(client, sent, res);
    await detectBounces(client, sent, now, res);
  } finally {
    await client.close().catch(() => {});
  }
  return res;
}
