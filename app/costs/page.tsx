import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui";
import { formatInr, pricing, USD_INR } from "@/lib/costs";
import { getUsage } from "@/lib/costs/usage";
import { getCandidate } from "@/lib/session";
import { FinderCalculator } from "./finder-calculator";

export const metadata: Metadata = { title: "Costs" };

export default async function CostsPage() {
  const candidate = await getCandidate();
  const u = candidate ? await getUsage(candidate.id) : null;
  const tools = pricing.emailTools.filter((t) => t.usdPer1000 !== null);
  return (
    <>
      <PageHeader title="Costs" description="What this session used, and what finding founder emails costs compared with paid tools." />
      <div className="grid gap-10">
        <section className="grid gap-4">
          <h2 className="font-display text-3xl">Writing emails</h2>
          {u ? (
            <dl className="grid gap-px overflow-hidden rounded-sm border bg-line sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Tokens used", (u.inputTokens + u.outputTokens).toLocaleString("en-IN")],
                ["Drafts", String(u.emails)],
                ["Cost per email", formatInr(u.costPerEmailInr)],
                ["Same email at list price", formatInr(u.paidPerEmailInr)],
              ].map(([label, value]) => (
                <div key={label} className="bg-card p-5">
                  <dt className="text-sm text-muted">{label}</dt>
                  <dd className="mt-1 text-2xl font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          ) : <p className="text-muted">Start a profile to see its usage.</p>}
          <p className="text-sm text-muted">
            Template drafts use no tokens. List prices are for {pricing.llm.map((m, i) => (
              <span key={m.model}>{i > 0 && ", "}<a className="underline" href={m.sourceUrl}>{m.model}</a></span>
            ))}, at ₹{USD_INR} to the dollar.
          </p>
        </section>
        <section className="grid gap-4">
          <h2 className="font-display text-3xl">Finding founder emails</h2>
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <FinderCalculator defaultVpsInr={Math.round((pricing.vps[0]?.priceUsdPerMonth ?? 0) * USD_INR)} />
            <Card>
              <h3 className="font-semibold">Paid tools, per 1,000 credits</h3>
              <table className="mt-3 w-full text-sm">
                <thead className="text-left text-muted"><tr><th className="micro py-2 font-normal">Tool</th><th className="micro py-2 text-right font-normal">Price</th></tr></thead>
                <tbody>
                  {tools.map((t) => (
                    <tr key={t.name + t.plan} className="border-t">
                      <td className="py-2"><a className="underline" href={t.sourceUrl}>{t.name}</a><span className="block text-muted">{t.plan}</span></td>
                      <td className="py-2 text-right tabular-nums">{formatInr(t.usdPer1000! * USD_INR)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-sm text-muted">Read from each tool&apos;s pricing page on {pricing.checkedOn}. Apollo&apos;s page shows no price we could read.</p>
            </Card>
          </div>
        </section>
      </div>
    </>
  );
}
