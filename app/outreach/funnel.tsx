import type { Funnel } from "@/lib/tracking/funnel";
import { MIN_FOR_RATES } from "@/lib/tracking/funnel";

function Bar({ label, n, of, rate }: { label: string; n: number; of: number; rate: number | null }) {
  const width = of === 0 ? 0 : Math.max(2, Math.round((n / of) * 100));
  return (
    <div className="grid gap-1">
      <div className="flex justify-between gap-2 text-sm"><span>{label}</span><span className="font-medium">{n}{rate !== null && <span className="font-normal text-muted"> ({rate}%)</span>}</span></div>
      <div className="h-2 rounded bg-ink/5" role="img" aria-label={`${label}: ${n} of ${of}`}><div className="h-2 rounded bg-proof" style={{ width: `${width}%` }} /></div>
    </div>
  );
}

export function FunnelPanel({ funnel }: { funnel: Funnel }) {
  return (
    <section aria-labelledby="funnel" className="mb-10 max-w-xl rounded-lg border bg-surface p-4">
      <h2 id="funnel" className="text-lg font-semibold">How it is going</h2>
      <div className="mt-3 grid gap-3">
        <Bar label="Sent" n={funnel.sent} of={funnel.sent} rate={null} />
        <Bar label="Viewed" n={funnel.viewed} of={funnel.sent} rate={funnel.viewRate} />
        <Bar label="Replied" n={funnel.replied} of={funnel.sent} rate={funnel.replyRate} />
      </div>
      {!funnel.enoughData && <p className="mt-3 text-sm text-muted">Too little data for rates. They show after {MIN_FOR_RATES} sent emails.</p>}
      {funnel.bySignal.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-semibold">Replies by strongest reason for the match</h3>
          <div className="mt-2 grid gap-3">
            {funnel.bySignal.map((s) => <Bar key={s.signal} label={`${s.label}, ${s.sent} sent`} n={s.replied} of={s.sent} rate={s.rate} />)}
          </div>
        </div>
      )}
    </section>
  );
}
