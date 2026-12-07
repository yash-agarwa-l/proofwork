"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Button, Card, Field, Notice, Textarea } from "@/components/ui";
import { api } from "@/lib/api";

interface Draft {
  number: number; status: string; reason: string; subject: string; sentences: { text: string; kind: string }[];
  problems: string[]; canSend: boolean; sentAt: string | null;
}

export function FollowUpEditor({ outreachId, line, canCreate, canWrite, drafts }: { outreachId: string; line: string; canCreate: boolean; canWrite: boolean; drafts: Draft[] }) {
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
    <div className="grid max-w-2xl gap-6">
      <Notice>{line}</Notice>
      {error && <Notice tone="flag">{error}</Notice>}
      {note && <Notice tone="caution">{note}</Notice>}
      {canCreate && <div><Button disabled={busy} onClick={() => void run(() => call("", "POST", {}))}>Write the follow-up</Button></div>}
      {drafts.map((d) => {
        const editable = d.status === "draft";
        return (
          <Card key={d.number} className="grid gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">Follow-up {d.number}</h2>
              <Badge tone={d.status === "sent" ? "proof" : "neutral"}>{d.status === "sent" ? "Sent" : d.status === "sending" ? "Sending" : "Draft"}</Badge>
            </div>
            <p className="text-sm text-muted">{d.reason}. Subject: {d.subject}</p>
            {d.sentences.map((s, i) => (
              <Field key={i} id={`f${d.number}-${i}`} label={s.kind === "greeting" ? "Greeting" : s.kind === "ask" ? "Ask" : s.kind === "signoff" ? "Sign-off" : "What is new"}>
                <Textarea id={`f${d.number}-${i}`} className="min-h-14" disabled={!editable || busy} value={texts[d.number]?.[i] ?? s.text}
                  onChange={(e) => setTexts((t) => ({ ...t, [d.number]: (t[d.number] ?? d.sentences.map((x) => x.text)).map((x, j) => (j === i ? e.target.value : x)) }))} />
              </Field>
            ))}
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
