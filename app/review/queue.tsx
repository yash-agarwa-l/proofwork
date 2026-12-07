"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge, Button, Card } from "@/components/ui";
import { cn } from "@/lib/utils";

export type QueueRow = { id: string; founder: string; startup: string; status: string };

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

  if (shown.length === 0) return <Card><p>You skipped every draft. <Link href="/outreach" className="underline">Go to Outreach</Link> or reload this page to see them again.</p></Card>;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2" role="toolbar" aria-label="Review queue">
        <Button variant="secondary" size="sm" onClick={prev} disabled={at === 0}>Previous (K)</Button>
        <Button variant="secondary" size="sm" onClick={next} disabled={at >= shown.length - 1}>Next (J)</Button>
        <Button size="sm" onClick={edit}>Edit (E)</Button>
        <Button variant="secondary" size="sm" onClick={skip}>Skip (X)</Button>
      </div>
      <p className="text-sm text-muted">Shortcuts: J next, K previous, E edit, X skip. Nothing here sends an email.</p>
      <ul className="grid gap-3" aria-label="Drafts">
        {shown.map((r) => (
          <li key={r.id}>
            <Card aria-current={r === current ? "true" : undefined} className={cn("flex items-center justify-between gap-4", r === current && "border-verified ring-2 ring-verified/30")}>
              <span><span className="font-medium">{r.founder}</span> <span className="text-muted">at {r.startup}</span>{r.status === "scheduled" && <Badge className="ml-2">Scheduled</Badge>}</span>
              <Link href={`/review/${r.id}`} className="underline">Review</Link>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
