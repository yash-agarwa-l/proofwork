import { NextResponse } from "next/server";
import { notFound, route, uuidParam } from "@/lib/http";
import { deleteFounder } from "@/lib/privacy";
import { requireOwner } from "@/lib/session";

export const DELETE = route(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  await requireOwner();
  if (!(await deleteFounder(uuidParam((await params).id)))) throw notFound("Founder not found");
  return NextResponse.json({ deleted: true });
});
