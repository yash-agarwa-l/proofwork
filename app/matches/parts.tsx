import type { EmailClass, FactRef, MatchReason } from "@/lib/contracts";
import { SIGNAL_LABEL } from "@/lib/labels";
import { safeUrl } from "@/lib/matching/url";
import type { SignalBreakdown } from "@/lib/matching/score";
import { EmailClassBadge } from "@/components/ui";
import { FactChip } from "@/components/ui/fact-chip";

export function EmailBadge({ cls, confidence }: { cls: EmailClass | null; confidence: number | null }) {
  return <EmailClassBadge value={cls} confidence={confidence} />;
}

export function SourceLink({ url }: { url?: string }) {
  const href = safeUrl(url);
  if (!href) return null;
  return <a href={href} target="_blank" rel="noopener noreferrer" className="text-verified underline underline-offset-2">Source</a>;
}

/** Quiet by default, clear on focus and on touch screens. Never hover only. */
export const quietControl = "text-muted hover:text-ink focus-visible:border-ink focus-visible:text-ink pointer-coarse:border-ink/25 pointer-coarse:text-ink";

/** One chip per reason. Hover, tap or Enter shows the facts behind it, with their sources. */
export function ReasonList({ reasons, refs }: { reasons: MatchReason[]; refs: Record<string, FactRef> }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {reasons.map((r) => {
        const facts = r.factIds.map((id) => refs[id]).filter((x): x is FactRef => Boolean(x));
        return (
          <li key={r.signal} className="min-w-0 max-w-full">
            <FactChip
              source={facts.length === 0 ? "No facts to show." : (
                <ul className="grid gap-2">
                  {facts.map((f) => (
                    <li key={f.id}>
                      {f.text} <SourceLink url={f.sourceUrl} />
                      {!f.sourceUrl && f.owner === "candidate" && <span> (from your profile)</span>}
                    </li>
                  ))}
                </ul>
              )}
            >
              {r.text}
            </FactChip>
          </li>
        );
      })}
    </ul>
  );
}

/** Every signal, zeros included, with why it is zero. */
export function Breakdown({ rows, excludedBy }: { rows: SignalBreakdown[]; excludedBy?: string }) {
  return (
    <details className="text-sm open:w-full">
      <summary className={`inline-flex min-h-10 items-center rounded-sm border border-transparent px-2 underline underline-offset-2 ${quietControl}`}>Why this score</summary>
      {excludedBy && <p className="mt-2 text-danger">Filtered out: {excludedBy}.</p>}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-80 text-left">
          <caption className="sr-only">Contribution of each signal to the score</caption>
          <thead className="micro text-muted">
            <tr><th scope="col" className="py-1 pr-2 font-medium">Signal</th><th scope="col" className="py-1 pr-2 font-medium">Weight</th><th scope="col" className="py-1 pr-2 font-medium">Points</th><th scope="col" className="py-1 font-medium">Detail</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.signal} className="border-t align-top">
                <th scope="row" className="py-1 pr-2 font-normal">{SIGNAL_LABEL[r.signal]}</th>
                <td className="py-1 pr-2 font-mono text-[13px]">{Math.round(r.weight * 100)}%</td>
                <td className="py-1 pr-2 font-mono text-[13px]">{r.points.toFixed(1)}</td>
                <td className="py-1 text-muted">{r.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
