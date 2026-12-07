"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { api } from "@/lib/api";

const MODES = [
  { value: "advice", title: "Ask for advice", text: "Ask for 15 minutes to hear how they got started. No job is mentioned." },
  { value: "apply", title: "Apply for a role", text: "Say you want to work with them and ask whether they are hiring." },
] as const;

export function WriteEmail({ founderId, name }: { founderId: string; name: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<(typeof MODES)[number]["value"]>("advice");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function go() {
    setBusy(true);
    setError(undefined);
    try {
      const draft = await api<{ id: string }>("/api/outreach/compose", { method: "POST", body: { founderId, mode } });
      router.push(`/review/${draft.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 rounded-sm border border-ink/25 bg-card p-4 sm:p-6">
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-display text-2xl">Write an email to {name}</legend>
        {MODES.map((m) => (
          <label key={m.value} className="flex min-h-12 items-start gap-3 rounded-sm border p-3 has-[:checked]:border-ink has-[:checked]:bg-highlight-soft">
            <input type="radio" name="mode" value={m.value} checked={mode === m.value} onChange={() => setMode(m.value)} className="mt-1 size-4 accent-ink" />
            <span><span className="block font-medium">{m.title}</span><span className="block text-sm text-muted">{m.text}</span></span>
          </label>
        ))}
      </fieldset>
      {error && <Notice tone="flag">{error}</Notice>}
      <div className="flex flex-wrap items-center gap-4">
        <Button size="lg" onClick={go} disabled={busy}>{busy ? "Writing a draft…" : "Write an email"}</Button>
        <p className="text-sm text-muted">You review and edit the draft before anything is sent.</p>
      </div>
    </div>
  );
}
