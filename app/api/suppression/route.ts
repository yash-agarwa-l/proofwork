import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { readJson, route } from "@/lib/http";
import { requireOwner } from "@/lib/session";

const Entry = z.object({ value: z.string().trim().toLowerCase().min(3).max(254).regex(/^[^\s<>@]*@?[^\s<>@]+\.[^\s<>@]+$/, "Enter an email address or a domain.") });

export const POST = route(async (req: Request) => {
  await requireOwner();
  const value = (await readJson(req, Entry)).value.replace(/^@/, "");
  const db = await getDb();
  await db.insert(schema.suppression).values({ value, kind: value.includes("@") ? "email" : "domain", reason: "Added by owner" }).onConflictDoNothing();
  return NextResponse.json({ value });
});

export const DELETE = route(async (req: Request) => {
  await requireOwner();
  const { value } = await readJson(req, Entry);
  const db = await getDb();
  await db.delete(schema.suppression).where(eq(schema.suppression.value, value));
  return NextResponse.json({ value });
});
