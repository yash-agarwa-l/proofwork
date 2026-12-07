import Link from "next/link";
import { formatInr } from "@/lib/costs";
import { getUsage } from "@/lib/costs/usage";
import { getCandidate } from "@/lib/session";

export async function CostMeter() {
  const candidate = await getCandidate();
  if (!candidate) return null;
  const u = await getUsage(candidate.id);
  return (
    <Link href="/costs" className="hover:text-ink">
      {(u.inputTokens + u.outputTokens).toLocaleString("en-IN")} tokens used, {formatInr(u.costPerEmailInr)} per email
    </Link>
  );
}
