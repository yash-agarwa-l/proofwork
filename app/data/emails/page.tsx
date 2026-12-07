import type { Metadata } from "next";
import { Badge, Card, Empty, Notice, PageHeader, type Tone } from "@/components/ui";
import { getEmailReport } from "@/lib/emailfinder/service";
import { EMAIL_CLASS_LABEL } from "@/lib/labels";
import { isOwner } from "@/lib/session";

export const metadata: Metadata = { title: "Email verification" };
export const dynamic = "force-dynamic";

const TONE = { verified: "proof", risky: "caution", guess: "neutral", invalid: "flag" } as const satisfies Record<string, Tone>;
const pct = (n: number | null) => (n === null ? "No data" : `${n}%`);

export default async function EmailsPage() {
  const owner = await isOwner();
  const { summary, rows } = await getEmailReport({ reveal: owner });
  const stats: [string, string][] = [
    ["Verified", String(summary.counts.verified)], ["Risky", String(summary.counts.risky)], ["Guess", String(summary.counts.guess)], ["Invalid", String(summary.counts.invalid)],
    ["Catch-all domains", pct(summary.catchAllPercent)], ["Inconclusive", pct(summary.inconclusivePercent)], ["Not testable", pct(summary.notTestablePercent)], ["No MX", String(summary.mxMissing)],
  ];
  return (
    <div>
      <PageHeader title="Email verification" description="How sure we are of each founder's address, and why. A catch-all or inconclusive domain can never be verified." />
      {!owner && <Notice className="mb-6">Addresses are masked. Only the owner sees them in full.</Notice>}
      {rows.length === 0 ? (
        <Empty title="No founders yet">Load the seed data, then run the email finder on your own machine.</Empty>
      ) : (
        <>
          <dl className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {stats.map(([label, value]) => (
              <Card key={label} className="p-4">
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="text-2xl font-semibold">{value}</dd>
              </Card>
            ))}
          </dl>
          <div className="overflow-x-auto rounded-sm border bg-card">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <caption className="sr-only">One row per founder</caption>
              <thead className="border-b bg-paper">
                <tr>{["Founder", "Startup", "Address", "Class", "Evidence"].map((h) => <th key={h} scope="col" className="micro px-3 py-2 font-normal text-muted">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.founderId} className="border-b last:border-0 align-top">
                    <th scope="row" className="px-3 py-2 font-medium">{r.founder}</th>
                    <td className="px-3 py-2">{r.startup}</td>
                    <td className="px-3 py-2 font-mono text-xs break-all">{r.address ?? "None"}</td>
                    <td className="px-3 py-2">{r.class ? <Badge tone={TONE[r.class]}>{EMAIL_CLASS_LABEL[r.class]} {r.confidence}</Badge> : "None"}</td>
                    <td className="px-3 py-2 text-muted">{r.evidence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
