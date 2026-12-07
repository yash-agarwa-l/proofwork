"use client";

import { useState } from "react";
import { Badge, Button, Empty, Input, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import type { FactKind } from "@/lib/contracts";
import type { FactDto } from "@/lib/intake/schemas";
import { cn } from "@/lib/utils";

const GROUPS: [FactKind, string, string][] = [
  ["education", "Education", "College or school"],
  ["company", "Companies", "Company"],
  ["skill", "Skills", "Skill"],
  ["community", "Communities", "GSoC, GDG, MLH, hackathons"],
  ["interest", "Interests", "Topic"],
  ["achievement", "Achievements", "One line"],
];

function Chip({ fact, onChange, onRemove, onError }: { fact: FactDto; onChange: (f: FactDto) => void; onRemove: () => void; onError: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(fact.value);
  const [busy, setBusy] = useState(false);

  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    try { return await fn(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  }
  const confirm = () => run(async () => onChange(await api<FactDto>(`/api/profile/facts/${fact.id}`, { method: "PATCH", body: { confirmed: true } })));
  const save = () => run(async () => {
    onChange(await api<FactDto>(`/api/profile/facts/${fact.id}`, { method: "PATCH", body: { value: draft, confirmed: true } }));
    setEditing(false);
  });
  const remove = () => run(async () => { await api(`/api/profile/facts/${fact.id}`, { method: "DELETE" }); onRemove(); });

  const shown = fact.normalizedValue !== fact.value ? `${fact.value} (${fact.normalizedValue})` : fact.value;
  const source = fact.sourceSpan ? `From your CV: "${fact.sourceSpan}"` : fact.source === "form" ? "Added by you" : "No source text";

  if (editing) {
    return (
      <li className="flex flex-wrap items-center gap-2 rounded-md border bg-surface p-2">
        <Input aria-label={`Edit ${fact.value}`} value={draft} onChange={(e) => setDraft(e.target.value)} className="h-8 w-56" maxLength={200}
          onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) void save(); if (e.key === "Escape") setEditing(false); }} />
        <Button size="sm" onClick={save} disabled={busy || !draft.trim()}>Save</Button>
        <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setDraft(fact.value); }}>Cancel</Button>
      </li>
    );
  }
  return (
    <li className={cn("rounded-md border bg-surface", fact.confirmed ? "border-proof/40" : "border-caution/40")}>
      <div className="flex flex-wrap items-center gap-1 p-1">
        <button type="button" aria-expanded={open} title={source} onClick={() => setOpen((o) => !o)} className="rounded px-2 py-1 text-left text-sm font-medium hover:bg-ink/5">
          {shown}
        </button>
        <Badge tone={fact.confirmed ? "proof" : "caution"}>{fact.confirmed ? "Confirmed" : "Check"}</Badge>
        {!fact.confirmed && <Button size="sm" variant="ghost" onClick={confirm} disabled={busy} aria-label={`Confirm ${fact.value}`}>Confirm</Button>}
        <Button size="sm" variant="ghost" onClick={() => setEditing(true)} disabled={busy} aria-label={`Edit ${fact.value}`}>Edit</Button>
        <Button size="sm" variant="ghost" onClick={remove} disabled={busy} aria-label={`Delete ${fact.value}`}>Delete</Button>
      </div>
      {open && <p className="border-t px-3 py-2 text-sm text-muted">{source}</p>}
    </li>
  );
}

function AddFact({ kind, label, onAdded, onError }: { kind: FactKind; label: string; onAdded: (f: FactDto) => void; onError: (m: string) => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!value.trim()) return;
    setBusy(true);
    try { onAdded(await api<FactDto>("/api/profile/facts", { method: "POST", body: { kind, value } })); setValue(""); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <Input aria-label={`Add to ${label}`} placeholder={`Add: ${label}`} value={value} onChange={(e) => setValue(e.target.value)} maxLength={200} className="max-w-xs" />
      <Button type="submit" variant="secondary" disabled={busy || !value.trim()}>Add</Button>
    </form>
  );
}

export function FactsSection({ facts, setFacts }: { facts: FactDto[]; setFacts: (f: FactDto[] | ((f: FactDto[]) => FactDto[])) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const unconfirmed = facts.filter((f) => !f.confirmed).length;

  async function confirmAll() {
    setBusy(true); setError(null);
    try { setFacts((await api<{ facts: FactDto[] }>("/api/profile/facts/confirm", { method: "POST", body: { all: true } })).facts); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-muted">Tap a fact to see where it came from.</p>
        {unconfirmed > 0 && <Button variant="secondary" onClick={confirmAll} disabled={busy}>Confirm all ({unconfirmed})</Button>}
      </div>
      {error && <Notice tone="flag">{error}</Notice>}
      {facts.length === 0 && <Empty title="No facts yet">Upload a CV above, or add facts by hand below.</Empty>}
      {GROUPS.map(([kind, title, placeholder]) => {
        const items = facts.filter((f) => f.kind === kind);
        return (
          <div key={kind} className="grid gap-2">
            <h3 className="text-sm font-semibold">{title}</h3>
            {items.length > 0 && (
              <ul className="flex flex-wrap gap-2">
                {items.map((f) => (
                  <Chip key={f.id} fact={f} onError={setError}
                    onChange={(n) => setFacts((all) => all.map((x) => (x.id === n.id ? n : x)))}
                    onRemove={() => setFacts((all) => all.filter((x) => x.id !== f.id))} />
                ))}
              </ul>
            )}
            <AddFact kind={kind} label={placeholder} onError={setError} onAdded={(n) => setFacts((all) => (all.some((x) => x.id === n.id) ? all.map((x) => (x.id === n.id ? n : x)) : [...all, n]))} />
          </div>
        );
      })}
    </div>
  );
}

