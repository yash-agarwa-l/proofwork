"use client";

import { useState } from "react";
import { Badge, Button, EmptyState, Field, Input, Notice, Select } from "@/components/ui";
import { FactChip } from "@/components/ui/fact-chip";
import { api } from "@/lib/api";
import type { FactKind } from "@/lib/contracts";
import type { BasicsDto, FactDto } from "@/lib/intake/schemas";
import { BasicsForm } from "./basics-form";

const GROUPS: [FactKind, string, string][] = [
  ["education", "Education", "College or school"],
  ["company", "Companies", "Company"],
  ["skill", "Skills", "Skill"],
  ["community", "Communities", "GSoC, GDG, MLH, hackathons"],
  ["interest", "Interests", "Topic"],
  ["achievement", "Achievements", "One line"],
];

function Item({ fact, onChange, onRemove, onError }: { fact: FactDto; onChange: (f: FactDto) => void; onRemove: () => void; onError: (m: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(fact.value);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try { await fn(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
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
      <li className="flex flex-wrap items-center gap-2">
        <Input aria-label={`Edit ${fact.value}`} value={draft} onChange={(e) => setDraft(e.target.value)} className="w-64 font-mono sm:text-[13px]" maxLength={200} autoFocus
          onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) void save(); if (e.key === "Escape") setEditing(false); }} />
        <Button onClick={save} disabled={busy || !draft.trim()}>Save</Button>
        <Button variant="ghost" onClick={() => { setEditing(false); setDraft(fact.value); }}>Cancel</Button>
      </li>
    );
  }
  return (
    <li className="flex items-center gap-2">
      <FactChip tone={fact.confirmed ? "verified" : "highlight"} source={source}
        actions={<>
          <Button size="md" variant="secondary" onClick={() => setEditing(true)} disabled={busy} aria-label={`Edit ${fact.value}`}>Edit</Button>
          <Button size="md" variant="secondary" onClick={remove} disabled={busy} aria-label={`Delete ${fact.value}`}>Delete</Button>
        </>}>
        {shown}
      </FactChip>
      {fact.confirmed ? <Badge tone="verified">Confirmed</Badge> : (
        <>
          <Badge tone="highlight">Check</Badge>
          <Button variant="secondary" onClick={confirm} disabled={busy} aria-label={`Confirm ${fact.value}`}>Confirm</Button>
        </>
      )}
    </li>
  );
}

function AddFact({ onAdded, onError }: { onAdded: (f: FactDto) => void; onError: (m: string) => void }) {
  const [kind, setKind] = useState<FactKind>("skill");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const label = GROUPS.find((g) => g[0] === kind)?.[2] ?? "Fact";
  async function add() {
    if (!value.trim()) return;
    setBusy(true);
    try { onAdded(await api<FactDto>("/api/profile/facts", { method: "POST", body: { kind, value } })); setValue(""); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <form className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)_auto] sm:items-start" onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <Field id="add-kind" label="Kind"><Select id="add-kind" value={kind} onChange={(e) => setKind(e.target.value as FactKind)}>{GROUPS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Select></Field>
      <Field id="add-value" label="Add a fact" help={`For example: ${label}`}><Input id="add-value" value={value} onChange={(e) => setValue(e.target.value)} maxLength={200} /></Field>
      <div className="sm:mt-7"><Button type="submit" variant="secondary" disabled={busy || !value.trim()}>Add</Button></div>
    </form>
  );
}

export function FactsSection({ facts, setFacts, basics, onBasicsSaved, found, manualMessage, onGoToCv }: {
  facts: FactDto[]; setFacts: (f: FactDto[] | ((f: FactDto[]) => FactDto[])) => void;
  basics: BasicsDto; onBasicsSaved: (b: BasicsDto) => void;
  found: { added: number; usedFallback: boolean } | null; manualMessage: string | null; onGoToCv: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const unconfirmed = facts.filter((f) => !f.confirmed).length;

  async function confirmAll() {
    setBusy(true); setError(null);
    try { setFacts((await api<{ facts: FactDto[] }>("/api/profile/facts/confirm", { method: "POST", body: { all: true } })).facts); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="grid gap-6">
      {manualMessage && <Notice tone="caution">{manualMessage} Add your facts by hand below.</Notice>}
      {found && <Notice tone="proof">Found {found.added} new fact{found.added === 1 ? "" : "s"}. Check them below.</Notice>}
      {found?.usedFallback && <Notice tone="caution">Extracted without AI. Please check each fact.</Notice>}
      {error && <Notice tone="flag">{error}</Notice>}

      {facts.length === 0 ? (
        <EmptyState title="No facts yet" action={<Button variant="secondary" onClick={onGoToCv}>Upload a CV</Button>}>Upload a CV, or add a fact by hand with the form below.</EmptyState>
      ) : (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted">Tap a fact to see where it came from. {unconfirmed > 0 ? `${unconfirmed} to check.` : ""}</p>
            {unconfirmed > 0 && <Button variant="secondary" onClick={confirmAll} disabled={busy}>Confirm all ({unconfirmed})</Button>}
          </div>
          <div className="divide-y border-y">
            {GROUPS.map(([kind, title]) => {
              const items = facts.filter((f) => f.kind === kind);
              if (items.length === 0) return null;
              return (
                <div key={kind} className="grid gap-2 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
                  <h3 className="pt-2 text-sm font-medium">{title}</h3>
                  <ul className="flex flex-wrap gap-x-4 gap-y-2">
                    {items.map((f) => (
                      <Item key={f.id} fact={f} onError={setError}
                        onChange={(n) => setFacts((all) => all.map((x) => (x.id === n.id ? n : x)))}
                        onRemove={() => setFacts((all) => all.filter((x) => x.id !== f.id))} />
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <AddFact onError={setError} onAdded={(n) => setFacts((all) => (all.some((x) => x.id === n.id) ? all.map((x) => (x.id === n.id ? n : x)) : [...all, n]))} />

      <div className="grid gap-4 border-t pt-6">
        <h3 className="text-lg font-medium">Basics</h3>
        <BasicsForm key={`${basics.fullName}|${basics.email}|${basics.headline}`} initial={basics} onSaved={onBasicsSaved} />
      </div>
    </div>
  );
}
