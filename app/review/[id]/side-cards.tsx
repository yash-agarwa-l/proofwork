"use client";

import { useState } from "react";
import { Button, Card, Input, Notice, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import type { FactRef } from "@/lib/contracts";
import { buildVariant, type Channel, LIMITS } from "@/lib/variants";
import { safeHref } from "./logic";
import type { OutreachDraft } from "@/lib/contracts";

export type Profiles = { linkedin: string | null; x: string | null };
const TITLE: Record<Channel, string> = { linkedin: "LinkedIn note", x: "X message" };

/** The same sentences as a short text for LinkedIn or X. Copy and paste it yourself: nothing is sent from here. */
export function VariantCard({ draft, channel, proofUrl, profile }: { draft: OutreachDraft; channel: Channel; proofUrl: string | null; profile: string | null }) {
  const [copied, setCopied] = useState(false);
  const v = buildVariant({ sentences: draft.sentences, grounding: draft.grounding, proofUrl }, channel);
  const href = safeHref(profile ?? undefined);
  return (
    <Card>
      <h2 className="mb-1 font-display text-3xl">{TITLE[channel]}</h2>
      <p className="mb-4 text-sm text-muted">Up to {LIMITS[channel]} characters, made from the same sentences. Nothing is sent automatically: copy it and paste it yourself.</p>
      {!v.available ? <Notice tone="caution">{v.reason}</Notice> : (
        <div className="grid gap-3">
          <pre className="whitespace-pre-wrap break-words rounded-sm border bg-paper p-4 font-sans text-base leading-relaxed" aria-label={`${TITLE[channel]} text`}>{v.text}</pre>
          <p className="text-sm text-muted" aria-live="polite">{v.length} of {v.limit} characters{v.linkIncluded ? ", with your proof page link" : ", without the proof link (it did not fit)"}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { void navigator.clipboard.writeText(v.text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); }}>
              {copied ? "Copied" : "Copy"}
            </Button>
            {href && <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center rounded-sm border border-ink/25 bg-card px-4 text-sm font-medium hover:border-ink">Open profile</a>}
          </div>
          {!href && <p className="text-sm text-muted">No profile link is known for this founder.</p>}
        </div>
      )}
    </Card>
  );
}

/** Something the founder wrote in public, pasted with its link. It becomes a fact you can cite. */
export function NotesCard({ founderId, facts, onChanged }: { founderId: string; facts: FactRef[]; onChanged: () => Promise<void> }) {
  const notes = facts.filter((f) => f.id.startsWith("note:"));
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await api(`/api/founders/${founderId}/notes`, { method: "POST", body: { text, url } });
      setText(""); setUrl("");
      await onChanged();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  async function remove(id: string) {
    setBusy(true); setError(null);
    try {
      await api(`/api/founders/${founderId}/notes`, { method: "DELETE", body: { noteId: id.replace(/^note:/, "") } });
      await onChanged();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  return (
    <div>
      <p className="mb-3 text-sm text-muted">Paste a short post or line from them, with its link. You can then pick it as the source of a sentence.</p>
      {notes.length > 0 && (
        <ul className="mb-3 grid divide-y border-y">
          {notes.map((n) => (
            <li key={n.id} className="py-2 text-sm">
              <p className="break-words">{n.text}</p>
              <div className="mt-1 flex items-center justify-between gap-2">
                {safeHref(n.sourceUrl) && <a href={safeHref(n.sourceUrl)!} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center truncate text-verified underline">Source</a>}
                <Button variant="ghost" disabled={busy} onClick={() => void remove(n.id)}>Remove</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="grid gap-2">
        <label htmlFor="note-text" className="text-sm font-medium">What they wrote</label>
        <Textarea id="note-text" value={text} maxLength={600} onChange={(e) => setText(e.target.value)} required />
        <p className="text-sm text-muted">{text.length} of 600 characters</p>
        <label htmlFor="note-url" className="text-sm font-medium">Link to it</label>
        <Input id="note-url" type="url" inputMode="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} required />
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button type="submit" disabled={busy || !text.trim() || !url.trim()}>Add</Button>
      </form>
    </div>
  );
}
