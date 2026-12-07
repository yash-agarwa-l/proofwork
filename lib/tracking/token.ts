import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getEnv } from "@/lib/env";

export const MIN_DWELL_MS = 4000;
const MAX_TOKEN_AGE_MS = 24 * 60 * 60 * 1000;

const g = globalThis as unknown as { proofworkViewKey?: string };

function secret(): string {
  const env = getEnv();
  const configured = env.CRON_SECRET || env.OWNER_PASSCODE || env.DATABASE_URL;
  if (configured) return configured;
  g.proofworkViewKey ??= randomBytes(32).toString("hex");
  return g.proofworkViewKey;
}

const mac = (slug: string, renderedAt: number) =>
  createHmac("sha256", createHash("sha256").update(`proofwork-view:${secret()}`).digest()).update(`${slug}:${renderedAt}`).digest("base64url");

/** Embedded in the page, so the server can tell how long ago it was rendered. */
export function signRenderToken(slug: string, now = Date.now()): string {
  return `${now}.${mac(slug, now)}`;
}

export type TokenCheck = { ok: true; elapsedMs: number } | { ok: false; reason: "invalid" | "too_early" | "expired" };

export function verifyRenderToken(slug: string, token: string, now = Date.now()): TokenCheck {
  const [ts, sig, ...rest] = token.split(".");
  const renderedAt = Number(ts);
  if (!ts || !sig || rest.length > 0 || !Number.isSafeInteger(renderedAt) || renderedAt <= 0) return { ok: false, reason: "invalid" };
  const expected = Buffer.from(mac(slug, renderedAt));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: "invalid" };
  const elapsedMs = now - renderedAt;
  if (elapsedMs < MIN_DWELL_MS) return { ok: false, reason: "too_early" };
  if (elapsedMs > MAX_TOKEN_AGE_MS) return { ok: false, reason: "expired" };
  return { ok: true, elapsedMs };
}

/** For clicks: the signature must be ours, but no waiting is needed. */
export function hasValidSignature(slug: string, token: string): boolean {
  const r = verifyRenderToken(slug, token, Number(token.split(".")[0]) + MIN_DWELL_MS);
  return r.ok;
}

/** SHA-256 of slug, user agent and IP. The raw values are never stored. */
export function uaHash(slug: string, ua: string, ip: string): string {
  return createHash("sha256").update(`${slug}\n${ua}\n${ip}`).digest("hex");
}
