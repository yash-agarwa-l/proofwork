import type { EmailClass, FactRef, MatchReason } from "@/lib/contracts";
import { EMAIL_CLASS_LABEL, SIGNAL_LABEL } from "@/lib/labels";
import { safeUrl } from "@/lib/matching/url";
import type { SignalBreakdown } from "@/lib/matching/score";
import { Badge, type Tone } from "@/components/ui";

const EMAIL_TONE: Record<EmailClass, Tone> = { verified: "proof", risky: "caution", guess: "neutral", invalid: "flag" };

export function EmailBadge({ cls, confidence }: { cls: EmailClass | null; confidence: number | null }) {
  if (!cls) return <Badge>No email yet</Badge>;
  return <Badge tone={EMAIL_TONE[cls]}>{EMAIL_CLASS_LABEL[cls]} email{confidence !== null ? `, ${confidence}` : ""}</Badge>;
}

export function SourceLink({ url }: { url?: string }) {
  const href = safeUrl(url);
  if (!href) return null;
  return <a href={href} target="_blank" rel="noopener noreferrer" className="text-verified underline underline-offset-2">Source</a>;
}

/** Each reason opens to the facts it came from. */
export function ReasonList({ reasons, refs }: { reasons: MatchReason[]; refs: Record<string, FactRef> }) {
  return (
    <ul className="grid gap-1">
      {reasons.map((r) => {
        const facts = r.factIds.map((id) => refs[id]).filter((x): x is FactRef => Boolean(x));
        return (
          <li key={r.signal}>
            <details className="group">
              <summary className="flex cursor-pointer items-baseline gap-2 text-sm">
                <span aria-hidden className="text-verified">+</span>
                <span>{r.text}</span>
              </summary>
              <ul className="mt-1 mb-2 ml-5 grid gap-1 border-l pl-3 text-sm text-muted">
                {facts.length === 0 && <li>No facts to show.</li>}
                {facts.map((f) => (
                  <li key={f.id}>
                    {f.text} <SourceLink url={f.sourceUrl} />
                    {!f.sourceUrl && f.owner === "candidate" && <span> (from your profile)</span>}
                  </li>
                ))}
              </ul>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

/** Every signal, zeros included, with why it is zero. */
export function Breakdown({ rows, excludedBy }: { rows: SignalBreakdown[]; excludedBy?: string }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted underline underline-offset-2">Why this score</summary>
      {excludedBy && <p className="mt-2 text-danger">Filtered out: {excludedBy}.</p>}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-80 text-left">
          <caption className="sr-only">Contribution of each signal to the score</caption>
          <thead className="text-xs text-muted">
            <tr><th scope="col" className="py-1 pr-2 font-medium">Signal</th><th scope="col" className="py-1 pr-2 font-medium">Weight</th><th scope="col" className="py-1 pr-2 font-medium">Points</th><th scope="col" className="py-1 font-medium">Detail</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.signal} className="border-t align-top">
                <th scope="row" className="py-1 pr-2 font-normal">{SIGNAL_LABEL[r.signal]}</th>
                <td className="py-1 pr-2 tabular-nums">{Math.round(r.weight * 100)}%</td>
                <td className="py-1 pr-2 tabular-nums">{r.points.toFixed(1)}</td>
                <td className="py-1 text-muted">{r.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
