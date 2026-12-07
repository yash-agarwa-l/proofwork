import type { Funnel } from "@/lib/tracking/funnel";
import { MIN_FOR_RATES } from "@/lib/tracking/funnel";

/** The bar is empty for 0. */
function Bar({ label, n, of, rate }: { label: string; n: number; of: number; rate: number | null }) {
  const width = of === 0 || n === 0 ? 0 : Math.max(2, Math.round((n / of) * 100));
  return (
    <div className="grid gap-1">
      <div className="flex justify-between gap-2 text-sm"><span>{label}</span><span className="font-mono text-[13px]">{n}{rate !== null && <span className="text-muted"> ({rate}%)</span>}</span></div>
      <div className="h-2 rounded-sm bg-line" role="img" aria-label={`${label}: ${n} of ${of}`}><div className="h-2 rounded-sm bg-verified" style={{ width: `${width}%` }} /></div>
    </div>
  );
}

/** Sent, viewed and replied once, as a small funnel. The reply-by-reason part opens on request. */
export function FunnelPanel({ funnel }: { funnel: Funnel }) {
  return (
    <section aria-label="How it is going" className="mb-8 border-y py-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Bar label="Sent" n={funnel.sent} of={funnel.sent} rate={null} />
        <Bar label="Viewed" n={funnel.viewed} of={funnel.sent} rate={funnel.viewRate} />
        <Bar label="Replied" n={funnel.replied} of={funnel.sent} rate={funnel.replyRate} />
      </div>
      {!funnel.enoughData && <p className="mt-3 text-sm text-muted">Rates show after {MIN_FOR_RATES} sent emails.</p>}
      {funnel.bySignal.length > 0 && (
        <details className="mt-2">
          <summary className="flex min-h-10 items-center text-sm font-medium">Replies by strongest reason for the match</summary>
          <div className="grid gap-3 pb-2 sm:grid-cols-2 lg:grid-cols-3">
            {funnel.bySignal.map((s) => <Bar key={s.signal} label={`${s.label}, ${s.sent} sent`} n={s.replied} of={s.sent} rate={s.rate} />)}
          </div>
        </details>
      )}
    </section>
  );
}
