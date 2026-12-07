"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Button, Card, Field, Notice, Textarea } from "@/components/ui";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";

interface Draft {
  number: number; status: string; reason: string; subject: string; sentences: { text: string; kind: string; factIds: string[] }[];
  grounding: { sentenceIndex: number; unknownEntities: string[] }[];
  problems: string[]; canSend: boolean; sentAt: string | null;
}

export function FollowUpEditor({ first, outreachId, line, canCreate, canWrite, drafts }: { first: { subject: string; body: string }; outreachId: string; line: string; canCreate: boolean; canWrite: boolean; drafts: Draft[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const [texts, setTexts] = useState<Record<number, string[]>>(() => Object.fromEntries(drafts.map((d) => [d.number, d.sentences.map((s) => s.text)])));

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setError(null); setNote(null);
    try { await fn(); router.refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong. Try again."); } finally { setBusy(false); }
  }
  const call = (path: string, method: string, body: unknown) => api<{ note?: string | null }>(`/api/outreach/${outreachId}/follow-up${path}`, { method, body });

  return (
    <div className="grid gap-6">
      <Notice>{line}</Notice>
      {error && <Notice tone="flag">{error}</Notice>}
      {note && <Notice tone="caution">{note}</Notice>}
      {canCreate && <div><Button disabled={busy} onClick={() => void run(() => call("", "POST", {}))}>Write the follow-up</Button></div>}
      {first.body && (
        <details className="rounded-sm border border-ink/10 bg-card p-4 shadow-sm">
          <summary className="flex min-h-10 items-center font-medium">Your first email: {first.subject}</summary>
          <p className="mt-2 whitespace-pre-wrap text-[15px] leading-relaxed text-muted">{first.body}</p>
        </details>
      )}
      {drafts.map((d) => {
        const editable = d.status === "draft";
        return (
          <Card key={d.number} className="grid gap-4 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-3xl">Follow-up {d.number}</h2>
              <Badge tone={d.status === "sent" ? "verified" : "neutral"}>{d.status === "sent" ? "Sent" : d.status === "sending" ? "Sending" : "Draft"}</Badge>
            </div>
            <p className="font-mono text-[13px] text-muted">{d.reason}. Subject: {d.subject}</p>
            {editable ? d.sentences.map((s, i) => {
              const flagged = d.grounding.find((g) => g.sentenceIndex === i);
              const sourced = !flagged && s.factIds.length > 0;
              return (
                <Field key={i} id={`f${d.number}-${i}`} label={s.kind === "greeting" ? "Greeting" : s.kind === "ask" ? "Ask" : s.kind === "signoff" ? "Sign-off" : "What is new"}>
                  <Textarea id={`f${d.number}-${i}`} className={cn("min-h-14", sourced && "bg-highlight-soft", flagged && "border-danger")} disabled={!editable || busy} value={texts[d.number]?.[i] ?? s.text}
                    onChange={(e) => setTexts((t) => ({ ...t, [d.number]: (t[d.number] ?? d.sentences.map((x) => x.text)).map((x, j) => (j === i ? e.target.value : x)) }))} />
                  {sourced && <p className="text-sm"><span className="sourced">Tied to a fact of yours.</span></p>}
                  {flagged && <p className="text-sm text-danger">Not in your facts{flagged.unknownEntities.length > 0 ? `: ${flagged.unknownEntities.join(", ")}` : ""}. Reword it or remove it.</p>}
                </Field>
              );
            }) : (
              <div className="grid gap-3 leading-relaxed">
                {d.sentences.map((s, i) => (
                  <p key={i}><span className={cn(s.factIds.length > 0 && "sourced", d.grounding.some((g) => g.sentenceIndex === i) && "unsourced")}>{s.text}</span></p>
                ))}
              </div>
            )}
            {editable && d.problems.length > 0 && <Notice tone="caution"><ul className="list-disc pl-4">{d.problems.map((p) => <li key={p}>{p}</li>)}</ul></Notice>}
            {editable && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" disabled={busy} onClick={() => void run(() => call("", "PATCH", { number: d.number, texts: texts[d.number] }))}>Save changes</Button>
                <Button disabled={busy || !d.canSend} onClick={() => void run(async () => { const r = await call("/send", "POST", { number: d.number }); setNote(r.note ?? null); })}>Send follow-up</Button>
              </div>
            )}
          </Card>
        );
      })}
      {canWrite && drafts.every((d) => d.status === "sent") && (
        <Card className="grid gap-3">
          <h2 className="font-semibold">Write what is new yourself</h2>
          <Field id="manual" label="What is new since your last email?" help="One or two sentences, in your own words. Nothing is checked against a source.">
            <Textarea id="manual" maxLength={400} value={manual} onChange={(e) => setManual(e.target.value)} />
          </Field>
          <div><Button variant="secondary" disabled={busy || manual.trim() === ""} onClick={() => void run(() => call("", "POST", { manualText: manual }))}>Write the follow-up</Button></div>
        </Card>
      )}
    </div>
  );
}
