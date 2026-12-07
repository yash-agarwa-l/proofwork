import { NextResponse } from "next/server";
import { route } from "@/lib/http";
import { deleteCandidate } from "@/lib/privacy";
import { endSession, requireCandidate } from "@/lib/session";

/** Deletes everything this visitor stored. */
export const DELETE = route(async () => {
  await deleteCandidate((await requireCandidate()).id);
  await endSession();
  return NextResponse.json({ deleted: true });
});
