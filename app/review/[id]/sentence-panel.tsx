"use client";

import { useState } from "react";
import { Button, Input, Notice, Textarea } from "@/components/ui";
import type { FactRef, Sentence } from "@/lib/contracts";
import { safeHref, type SentenceState } from "./logic";

const OWNER_LABEL: Record<FactRef["owner"], string> = { candidate: "About you", founder: "About the founder", startup: "About the startup", proof: "Your proof" };

export interface PanelProps {
  index: number;
  sentence: Sentence;
  state: SentenceState;
  facts: FactRef[];
  lostSources: boolean;
  busy: boolean;
  onEdit: (text: string) => void;
  onFacts: (ids: string[]) => void;
  onOpinion: (on: boolean) => void;
  onRegenerate: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export function SentencePanel(p: PanelProps) {
  const { sentence: s } = p;
  const [mode, setMode] = useState<"view" | "edit" | "facts">("view");
  const [text, setText] = useState(s.text);
  const [picked, setPicked] = useState<string[]>(s.factIds);
  const [query, setQuery] = useState("");
  const cited = s.factIds.map((id) => p.facts.find((f) => f.id === id)).filter((f): f is FactRef => Boolean(f));
  const structural = s.kind === "greeting" || s.kind === "ask" || s.kind === "signoff";
  const shown = p.facts.filter((f) => f.text.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <section aria-label={`Sentence ${p.index + 1}`} className="grid gap-4" onKeyDown={(e) => { if (e.key === "Escape") p.onClose(); }}>
      <p className="text-sm leading-relaxed text-muted">“{s.text}”</p>

      {p.lostSources && (
        <Notice tone="caution">You edited this sentence, so it lost its sources. Choose the facts it comes from, or mark it as your opinion.</Notice>
      )}
      {p.state.type === "flagged" && <Notice tone="flag"><span className="font-medium">No proof for this sentence.</span> {p.state.reason}</Notice>}
      {p.state.type === "opinion" && <Notice>This is your own opinion. It is not tied to a fact, so it has no highlight.</Notice>}
      {p.state.type === "plain" && structural && <Notice>This is a {s.kind === "ask" ? "request" : s.kind}. It does not need a source.</Notice>}

      <div>
        <h3 className="mb-2 text-sm font-medium">Facts this sentence cites</h3>
        {cited.length === 0 ? <p className="text-sm text-muted">None.</p> : (
          <ul className="divide-y border-y">
            {cited.map((f) => {
              const href = safeHref(f.sourceUrl);
              return (
                <li key={f.id} className="grid gap-1 py-3 text-sm">
                  <span className="text-muted">{OWNER_LABEL[f.owner]}</span>
                  <p className="font-mono text-[13px] leading-relaxed break-words">{f.text}</p>
                  {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center font-mono text-[13px] break-all text-verified underline underline-offset-2">{new URL(href).hostname.replace(/^www\./, "")}</a>
                    : <p className="text-muted">No public source link.</p>}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {mode === "edit" && (
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { p.onEdit(text.trim()); setMode("view"); } }}>
          <label htmlFor={`edit-${p.index}`} className="text-sm font-medium">Edit this sentence</label>
          <Textarea id={`edit-${p.index}`} value={text} maxLength={800} onChange={(e) => setText(e.target.value)} autoFocus />
          <p className="text-sm text-muted">An edited sentence loses its sources until you choose facts again.</p>
          <div className="flex gap-2">
            <Button type="submit" className="h-10" disabled={p.busy || !text.trim()}>Apply edit</Button>
            <Button className="h-10" variant="secondary" onClick={() => { setText(s.text); setMode("view"); }}>Cancel</Button>
          </div>
        </form>
      )}

      {mode === "facts" && (
        <div className="grid gap-2">
          <label htmlFor={`search-${p.index}`} className="text-sm font-medium">Choose the facts this sentence comes from</label>
          <Input id={`search-${p.index}`} type="search" placeholder="Search facts" value={query} onChange={(e) => setQuery(e.target.value)} />
          <ul className="grid max-h-64 gap-1 overflow-y-auto rounded-md border p-2">
            {shown.length === 0 && <li className="p-2 text-sm text-muted">No fact matches.</li>}
            {shown.map((f) => (
              <li key={f.id}>
                <label className="flex items-start gap-2 rounded p-2 text-sm hover:bg-ink/5">
                  <input type="checkbox" className="mt-1" checked={picked.includes(f.id)}
                    onChange={(e) => setPicked((cur) => (e.target.checked ? [...cur, f.id] : cur.filter((x) => x !== f.id)))} />
                  <span><span className="text-muted">{OWNER_LABEL[f.owner]}: </span>{f.text}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button className="h-10" disabled={p.busy} onClick={() => { p.onFacts(picked); setMode("view"); }}>Use these facts</Button>
            <Button className="h-10" variant="secondary" onClick={() => { setPicked(s.factIds); setMode("view"); }}>Cancel</Button>
          </div>
        </div>
      )}

      {mode === "view" && (
        <div className="flex flex-wrap gap-2">
          <Button className="h-10" variant="secondary" onClick={() => { setText(s.text); setMode("edit"); }}>Edit</Button>
          {!structural && <Button className="h-10" variant="secondary" onClick={() => { setPicked(s.factIds); setMode("facts"); }}>Choose facts</Button>}
          {!structural && (
            <Button className="h-10" variant="secondary" disabled={p.busy} onClick={() => p.onOpinion(s.kind !== "opinion")}>
              {s.kind === "opinion" ? "Not my opinion" : "Mark as my opinion"}
            </Button>
          )}
          {s.kind !== "opinion" && <Button className="h-10" variant="secondary" disabled={p.busy} onClick={p.onRegenerate}>Write this sentence again</Button>}
          {!structural && <Button className="h-10" variant="danger" disabled={p.busy} onClick={p.onDelete}>Delete</Button>}
        </div>
      )}
    </section>
  );
}
