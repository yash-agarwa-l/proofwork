"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { buttonStyles } from "@/components/ui/button-styles";
import { Badge, Button, EmptyState } from "@/components/ui";
import { cn } from "@/lib/utils";

export type QueueRow = { id: string; founder: string; startup: string; status: string; /** Null when it could not be checked. */ problems: number | null };

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

/** J and K move, E opens the draft, X skips it. No key sends an email. */
export function Queue({ rows }: { rows: QueueRow[] }) {
  const router = useRouter();
  const [skipped, setSkipped] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const shown = rows.filter((r) => !skipped.includes(r.id));
  const current = shown[Math.min(at, shown.length - 1)];

  const next = () => setAt((i) => Math.min(i + 1, shown.length - 1));
  const prev = () => setAt((i) => Math.max(i - 1, 0));
  const edit = () => { if (current) router.push(`/review/${current.id}`); };
  const skip = () => { if (current) { setSkipped((s) => [...s, current.id]); setAt((i) => Math.min(i, shown.length - 2)); } };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === "j") next(); else if (k === "k") prev(); else if (k === "e") edit(); else if (k === "x") skip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (shown.length === 0) return <EmptyState title="You skipped every draft" action={<Link href="/outreach" className={buttonStyles({ variant: "secondary" })}>Go to Outreach</Link>}>Reload this page to see them again.</EmptyState>;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2" role="toolbar" aria-label="Review queue">
        <Button variant="secondary" onClick={prev} disabled={at === 0}>Previous (K)</Button>
        <Button variant="secondary" onClick={next} disabled={at >= shown.length - 1}>Next (J)</Button>
        <Button onClick={edit}>Edit (E)</Button>
        <Button variant="secondary" onClick={skip}>Skip (X)</Button>
      </div>
      <p className="text-sm text-muted">Shortcuts: J next, K previous, E edit, X skip. Nothing here sends an email.</p>
      <ul className="divide-y border-y" aria-label="Drafts">
        {shown.map((r) => (
          <li key={r.id} aria-current={r === current ? "true" : undefined} className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-l-2 border-l-transparent py-4 pl-4", r === current && "border-l-ink bg-highlight-soft")}>
            <div className="min-w-0">
              <p><span className="font-medium">{r.founder}</span> <span className="text-muted">at {r.startup}</span></p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                {r.problems === null ? <span className="text-muted">Not checked</span>
                  : r.problems === 0 ? <Badge tone="verified">Ready to send</Badge>
                  : <Badge tone="danger">{r.problems} {r.problems === 1 ? "problem" : "problems"} to fix</Badge>}
                {r.status === "scheduled" && <Badge>Scheduled</Badge>}
              </p>
            </div>
            <Link href={`/review/${r.id}`} aria-label={`Review the email to ${r.founder}`} className={buttonStyles({ variant: "secondary" })}>Review</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
