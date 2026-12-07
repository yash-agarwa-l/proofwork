import { and, eq, gt, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { getLivePage } from "./page-data";
import { isBotUserAgent } from "./bots";
import { MIN_DWELL_MS, hasValidSignature, uaHash, verifyRenderToken } from "./token";

export const DEDUPE_MS = 30 * 60 * 1000;
const MAX_DWELL_MS = 10 * 60 * 1000;

export interface Visitor { ua: string; ip: string }

export const visitorFrom = (headers: Headers): Visitor => ({
  ua: headers.get("user-agent") ?? "",
  ip: headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "",
});

/** Every page load. Never counted as real, and never stores the user agent or IP. */
export async function logHit(pageId: string, slug: string, v: Visitor) {
  const db = await getDb();
  await db.insert(schema.proofView).values({ proofPageId: pageId, uaHash: uaHash(slug, v.ua, v.ip), isBot: isBotUserAgent(v.ua), isReal: false });
}

export class ViewRejected extends Error {}

export type ViewResult = { found: false } | { found: true; counted: boolean };

/**
 * A real view. Throws ViewRejected for a forged, too early or expired token.
 * Bots, duplicates and views before sending return counted: false.
 */
export async function recordRealView(slug: string, token: string, claimedDwellMs: number | undefined, v: Visitor, now = Date.now()): Promise<ViewResult> {
  const live = await getLivePage(slug, new Date(now));
  if (!live) return { found: false };
  const check = verifyRenderToken(slug, token, now);
  if (!check.ok) throw new ViewRejected(check.reason);
  if (isBotUserAgent(v.ua)) return { found: true, counted: false };
  if (live.outreach.status === "draft" || live.outreach.status === "scheduled") return { found: true, counted: false };
  const hash = uaHash(slug, v.ua, v.ip);
  const dwellMs = Math.max(MIN_DWELL_MS, Math.min(claimedDwellMs ?? check.elapsedMs, check.elapsedMs, MAX_DWELL_MS));
  const db = await getDb();
  const counted = await db.transaction(async (tx) => {
    // Serialise concurrent beacons for the same visitor and page.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${slug + hash}))`);
    const [dupe] = await tx.select({ id: schema.proofView.id }).from(schema.proofView).where(and(
      eq(schema.proofView.proofPageId, live.page.id), eq(schema.proofView.uaHash, hash), eq(schema.proofView.isReal, true),
      gt(schema.proofView.ts, new Date(now - DEDUPE_MS)),
    )).limit(1);
    if (dupe) return false;
    await tx.insert(schema.proofView).values({ proofPageId: live.page.id, uaHash: hash, isBot: false, isReal: true, dwellMs });
    await tx.update(schema.outreach).set({ status: "viewed" })
      .where(and(eq(schema.outreach.id, live.outreach.id), eq(schema.outreach.status, "sent")));
    return true;
  });
  return { found: true, counted };
}

/** A click on a proof item, only for items that are on this page. */
export async function recordClick(slug: string, token: string, itemId: string, v: Visitor, now = Date.now()): Promise<ViewResult> {
  const live = await getLivePage(slug, new Date(now));
  if (!live) return { found: false };
  if (!hasValidSignature(slug, token)) throw new ViewRejected("invalid");
  if (isBotUserAgent(v.ua) || !live.page.proofItemIds.includes(itemId)) return { found: true, counted: false };
  const hash = uaHash(slug, v.ua, v.ip);
  const db = await getDb();
  const [dupe] = await db.select({ id: schema.proofView.id }).from(schema.proofView).where(and(
    eq(schema.proofView.proofPageId, live.page.id), eq(schema.proofView.uaHash, hash), eq(schema.proofView.clickedProofId, itemId),
    gt(schema.proofView.ts, new Date(now - DEDUPE_MS)),
  )).limit(1);
  if (dupe) return { found: true, counted: false };
  await db.insert(schema.proofView).values({ proofPageId: live.page.id, uaHash: hash, isBot: false, isReal: false, clickedProofId: itemId });
  return { found: true, counted: true };
}
