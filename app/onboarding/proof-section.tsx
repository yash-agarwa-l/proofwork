"use client";

import { useEffect, useState } from "react";
import { Badge, Button, EmptyState, Field, Input, Notice, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { ProofKind } from "@/lib/contracts";
import type { ProofDto } from "@/lib/intake/schemas";
import { PROOF_KIND_LABEL } from "@/lib/labels";

const BLANK = { kind: "pr", title: "", url: "", summary: "", skills: "", metric: "" };

export function ProofSection({ initial, onCount }: { initial: ProofDto[]; onCount?: (n: number) => void }) {
  const [items, setItems] = useState(initial);
  useEffect(() => { onCount?.(items.length); }, [items.length, onCount]);
  const [form, setForm] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gh, setGh] = useState<{ name?: string; busy?: boolean; error?: string; message?: string }>({});
  const set = (k: keyof typeof BLANK) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const body = { kind: form.kind, title: form.title, url: form.url, summary: form.summary, skills: form.skills.split(",").map((s) => s.trim()).filter(Boolean), metric: form.metric.trim() || undefined };
      const item = await api<ProofDto>("/api/profile/proof", { method: "POST", body });
      setItems((all) => [...all, item]);
      setForm(BLANK);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  async function remove(id: string) {
    setError(null);
    try { await api(`/api/profile/proof/${id}`, { method: "DELETE" }); setItems((all) => all.filter((p) => p.id !== id)); } catch (err) { setError((err as Error).message); }
  }
  async function recheck(id: string) {
    setError(null);
    try { const n = await api<ProofDto>(`/api/profile/proof/${id}`, { method: "PATCH", body: { recheck: true } }); setItems((all) => all.map((p) => (p.id === id ? n : p))); } catch (err) { setError((err as Error).message); }
  }

  async function importGithub(e: React.FormEvent) {
    e.preventDefault();
    setGh({ busy: true }); setError(null);
    try {
      const r = await api<{ items: ProofDto[]; created: number; updated: number; partial: string | null }>("/api/profile/github", { method: "POST", body: { username: gh.name ?? "" } });
      setItems(r.items);
      setGh({ name: gh.name, message: `Added ${r.created}, updated ${r.updated}. Delete anything you do not want.${r.partial ? ` ${r.partial}` : ""}` });
    } catch (err) { setGh({ name: gh.name, error: (err as Error).message }); }
  }

  return (
    <div className="grid gap-6">
      <form onSubmit={importGithub} className="grid gap-3 sm:max-w-xl">
        <Field id="gh-user" label="Import from GitHub" help="The quickest way to add proof. Your own repositories and merged pull requests to other projects.">
          <div className="flex gap-2">
            <Input id="gh-user" value={gh.name ?? ""} onChange={(e) => setGh({ name: e.target.value })} placeholder="GitHub username" maxLength={39} autoCapitalize="none" spellCheck={false} />
            <Button type="submit" disabled={gh.busy || !(gh.name ?? "").trim()}>{gh.busy ? "Importing" : "Import"}</Button>
          </div>
        </Field>
        {gh.error && <Notice tone="flag">{gh.error}</Notice>}
        {gh.message && <Notice tone="proof">{gh.message}</Notice>}
      </form>
      {error && <Notice tone="flag">{error}</Notice>}
      {items.length === 0 ? <EmptyState title="No proof yet">Add a link to something you built or shipped. You can finish without it, but emails are stronger with it.</EmptyState> : (
        <ul className="divide-y border-y">
          {items.map((p) => (
            <li key={p.id} className="grid gap-2 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{p.title}</span>
                <Badge>{PROOF_KIND_LABEL[p.kind]}</Badge>
                {p.verified ? <Badge tone="proof">Link opens</Badge> : <Badge tone="caution">Link did not open</Badge>}
              </div>
              <a href={p.url} target="_blank" rel="noreferrer noopener" className="text-sm break-all text-verified underline">{p.url}</a>
              {p.summary && <p className="text-sm">{p.summary}</p>}
              {p.metric && <p className="text-sm text-muted">Result: {p.metric}</p>}
              {!p.verified && <Notice tone="caution">This link could not be opened{p.warning ? `: ${p.warning}` : "."} It will not be picked for emails until it opens.</Notice>}
              <div className="flex gap-2">
                {!p.verified && <Button variant="secondary" onClick={() => recheck(p.id)}>Check again</Button>}
                <Button variant="secondary" onClick={() => remove(p.id)} aria-label={`Delete ${p.title}`}>Delete</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="grid gap-4 border-t pt-6 sm:max-w-xl">
        <h3 className="text-lg font-medium">Add proof</h3>
        <Field id="proof-kind" label="Type"><Select id="proof-kind" value={form.kind} onChange={set("kind")}>{ProofKind.options.map((k) => <option key={k} value={k}>{PROOF_KIND_LABEL[k]}</option>)}</Select></Field>
        <Field id="proof-title" label="Title"><Input id="proof-title" value={form.title} onChange={set("title")} required maxLength={140} /></Field>
        <Field id="proof-url" label="Link" help="Starts with https://"><Input id="proof-url" type="url" value={form.url} onChange={set("url")} required /></Field>
        <Field id="proof-summary" label="One line about it"><Input id="proof-summary" value={form.summary} onChange={set("summary")} maxLength={280} /></Field>
        <Field id="proof-skills" label="Skills" help="Separate with commas."><Input id="proof-skills" value={form.skills} onChange={set("skills")} /></Field>
        <Field id="proof-metric" label="Result (optional)" help="For example: cut p95 latency by 40%."><Input id="proof-metric" value={form.metric} onChange={set("metric")} maxLength={120} /></Field>
        <div><Button type="submit" disabled={busy}>{busy ? "Checking the link" : "Add proof"}</Button></div>
      </form>
    </div>
  );
}
