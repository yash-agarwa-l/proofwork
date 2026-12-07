import type { Signal } from "@/lib/contracts";
import { SIGNAL_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";

type Part = { signal: Signal; weight: number; value: number };

/**
 * One segment per signal. Its width is how much that signal counts, and the filled part is how well it matches,
 * so the filled length over the whole bar is the score.
 */
export function ScoreBar({ score, parts, className }: { score: number; parts: Part[]; className?: string }) {
  const shown = parts.filter((p) => p.weight > 0);
  const label = `Score ${Math.round(score)} out of 100. ${shown.map((p) => `${SIGNAL_LABEL[p.signal]}: ${p.value > 0 ? `${Math.round(p.value * 100)}%` : "no match"}`).join(", ")}.`;
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <span className="w-9 shrink-0 text-right font-mono text-2xl leading-none" aria-hidden>{Math.round(score)}</span>
      <div role="img" aria-label={label} className="flex h-3 min-w-0 flex-1 gap-0.5">
        {shown.map((p) => (
          <span key={p.signal} title={`${SIGNAL_LABEL[p.signal]}: ${p.value > 0 ? `${Math.round(p.value * 100)}%` : "no match"}`} style={{ flexGrow: p.weight * 100 }} className="h-full basis-0 overflow-hidden rounded-[1px] bg-line">
            <span className="block h-full bg-verified" style={{ width: `${Math.min(1, Math.max(0, p.value)) * 100}%` }} />
          </span>
        ))}
      </div>
    </div>
  );
}
