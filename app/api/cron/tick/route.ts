import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { route } from "@/lib/http";
import { runTick } from "@/lib/schedule/tick";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const digest = (s: string) => createHash("sha256").update(s).digest();

export const POST = route(async (req: Request) => {
  const secret = getEnv().CRON_SECRET;
  if (!secret || secret.length < 16) return NextResponse.json({ error: "The scheduled job is not set up.", code: "not_configured" }, { status: 503 });
  const given = req.headers.get("x-cron-secret") ?? "";
  if (!timingSafeEqual(digest(given), digest(secret))) return NextResponse.json({ error: "Not allowed.", code: "unauthorized" }, { status: 401 });
  return NextResponse.json(await runTick(), { headers: { "cache-control": "no-store" } });
});
