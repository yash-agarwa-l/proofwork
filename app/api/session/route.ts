import { NextResponse } from "next/server";
import { z } from "zod";
import { readJson, route } from "@/lib/http";
import { fillWithSample } from "@/lib/sample";
import { startSession } from "@/lib/session";

/** Starts a fresh, private profile for this browser. */
export const POST = route(async (req: Request) => {
  const { from } = await readJson(req, z.object({ from: z.enum(["sample", "blank"]) }));
  const candidate = await startSession();
  if (from === "sample") await fillWithSample(candidate.id);
  return NextResponse.json({ next: from === "sample" ? "/matches" : "/onboarding" });
});
