import { NextResponse } from "next/server";
import { z } from "zod";
import { readJson, route } from "@/lib/http";
import { isOwner, signInOwner, signOutOwner } from "@/lib/session";

export const GET = route(async () => NextResponse.json({ owner: await isOwner() }));

export const POST = route(async (req: Request) => {
  const { passcode } = await readJson(req, z.object({ passcode: z.string().min(1).max(200) }));
  await signInOwner(passcode);
  return NextResponse.json({ owner: true });
});

export const DELETE = route(async () => {
  await signOutOwner();
  return NextResponse.json({ owner: false });
});
