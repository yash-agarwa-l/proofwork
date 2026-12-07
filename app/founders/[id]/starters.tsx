"use client";

import { useState } from "react";
import { Button, Card, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import type { StartersResponse } from "@/lib/starters";

const isWeb = (u?: string): u is string => Boolean(u && /^https?:\/\//i.test(u));

export function Starters({ founderId }: { founderId: string }) {
  const [data, setData] = useState<StartersResponse>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function load() {
    setBusy(true);
    setError(undefined);
    try { setData(await api<StartersResponse>(`/api/founders/${founderId}/starters`, { method: "POST" })); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Card className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Conversation starters</h2>
          <p className="text-sm text-muted">Openers for a call or a meetup, using only what you have in common.</p>
        </div>
        <Button variant="secondary" disabled={busy} onClick={load}>{busy ? "Writing…" : data ? "Suggest again" : "Suggest starters"}</Button>
      </div>
      {error && <Notice tone="flag">{error}</Notice>}
      {data && data.starters.length === 0 && <p className="text-sm text-muted">There is nothing confirmed in common to start from yet. Confirm more facts in your profile.</p>}
      {data && data.starters.length > 0 && (
        <ul className="grid gap-3" aria-live="polite">
          {data.starters.map((s) => (
            <li key={s.text} className="border-t pt-3">
              <p>{s.text}</p>
              <details className="mt-1 text-sm text-muted">
                <summary>Where this comes from</summary>
                <ul className="mt-2 grid gap-1">
                  {s.sources.map((f) => <li key={f.id}>{f.text}{isWeb(f.sourceUrl) && <> <a className="text-verified underline underline-offset-2" href={f.sourceUrl} target="_blank" rel="noopener noreferrer">Source</a></>}</li>)}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
