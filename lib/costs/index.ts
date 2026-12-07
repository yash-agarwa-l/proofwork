import pricing from "@/data/pricing.json";

export const USD_INR = pricing.usdInr.rate;
export { pricing };

/** What the same tokens would cost at the listed price. Models without a listed price give null. */
export function paidCostInr(model: string, inputTokens: number, outputTokens: number): number | null {
  const p = pricing.llm.find((m) => m.model === model);
  if (!p) return null;
  return ((inputTokens * p.inputUsdPerMTok + outputTokens * p.outputUsdPerMTok) / 1_000_000) * USD_INR;
}

export type FinderInputs = { founders: number; candidatesPerFounder: number; secondsPerProbe: number; parallelHosts: number; vpsInrPerMonth: number };

/** The VPS is charged for the share of a 730-hour month the run uses. */
export function finderCost(i: FinderInputs) {
  const probes = i.founders * i.candidatesPerFounder;
  const hours = (probes * i.secondsPerProbe) / Math.max(1, i.parallelHosts) / 3600;
  const total = (i.vpsInrPerMonth / 730) * hours;
  return { probes, hours, totalInr: total, per1000Inr: i.founders > 0 ? (total / i.founders) * 1000 : 0 };
}

export const formatInr = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: n !== 0 && Math.abs(n) < 10 ? (Math.abs(n) < 0.1 ? 4 : 2) : 0 }).format(n);
