"use client";

import { Popover } from "radix-ui";
import { useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const isWeb = (u?: string | null): u is string => Boolean(u && /^https?:\/\//i.test(u));

type Props = {
  /** The fact, or a reason built from facts. */
  children: ReactNode;
  /** Where it came from, such as the CV line. */
  source?: ReactNode;
  sourceUrl?: string | null;
  /** Green when confirmed, yellow when tied to a fact in use. */
  tone?: "neutral" | "verified" | "highlight";
  /** Buttons shown under the source, such as Edit or Delete. */
  actions?: ReactNode;
  className?: string;
};

const tones = { neutral: "border-line bg-card", verified: "border-verified/40 bg-verified-soft", highlight: "border-ink/15 bg-highlight" };

/** A fact in mono. Its source opens on hover with a mouse, and on tap, click or Enter. */
export function FactChip({ children, source, sourceUrl, tone = "neutral", actions, className }: Props) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hover = (next: boolean) => (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(next), next ? 120 : 200);
  };
  const face = cn("inline-block max-w-full rounded-sm border px-2 py-1 text-left font-mono text-[13px] leading-snug break-words", tones[tone], className);
  if (!source && !sourceUrl && !actions) return <span data-testid="fact-chip" className={face}>{children}</span>;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger data-testid="fact-chip" className={cn(face, "hover:border-ink/60")} onPointerEnter={hover(true)} onPointerLeave={hover(false)}>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={4} collisionPadding={16} onOpenAutoFocus={(e) => e.preventDefault()} onPointerEnter={hover(true)} onPointerLeave={hover(false)}
          className="z-50 grid w-72 max-w-[calc(100vw-2rem)] gap-2 rounded-md border border-ink/25 bg-card p-3 text-sm">
          {source && <div className="font-mono text-[13px] leading-relaxed break-words text-muted">{source}</div>}
          {isWeb(sourceUrl) && <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="font-mono text-[13px] break-all text-verified underline underline-offset-2">{new URL(sourceUrl).hostname.replace(/^www\./, "")}</a>}
          {actions && <div className="flex flex-wrap gap-2 border-t pt-2">{actions}</div>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
