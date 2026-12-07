"use client";

import { useState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import { MANUAL_FORM_CODES } from "@/lib/intake/codes";
import type { CvResponse } from "@/lib/intake/schemas";

const MAX = 4 * 1024 * 1024;

export function CvUpload({ sendsToGroq, onDone, onManual }: {
  sendsToGroq: boolean; onDone: (r: CvResponse) => void; onManual: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CvResponse | null>(null);

  async function upload(file: File | undefined) {
    setError(null); setResult(null);
    if (!file) return;
    if (file.size > MAX) return setError("That file is over 4 MB. Use a smaller PDF or Word file.");
    if (!/\.(pdf|docx)$/i.test(file.name)) return setError("Only PDF and Word (.docx) files work.");
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const r = await api<CvResponse>("/api/profile/cv", { method: "POST", body: form });
      setResult(r);
      onDone(r);
    } catch (e) {
      const err = e as Error & { code?: string };
      if (err.code && (MANUAL_FORM_CODES as readonly string[]).includes(err.code)) onManual(err.message);
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3">
      <Field id="cv-file" label="CV file" help={sendsToGroq ? "The text of your CV is sent to Groq to read it. Nothing is stored if reading fails." : "The text of your CV stays on this server. It is sent to Groq only when that provider is switched on, and it is not now."}>
        <Input id="cv-file" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" disabled={busy}
          onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} className="h-auto py-2" />
      </Field>
      {busy && <p role="status" className="text-sm text-muted">Reading your CV. This can take up to 15 seconds.</p>}
      {error && <Notice tone="flag">{error}</Notice>}
      {result?.usedFallback && <Notice tone="caution">Extracted without AI. Please check each fact.</Notice>}
      {result && <Notice tone="proof">Found {result.added} new fact{result.added === 1 ? "" : "s"}. Check them below.</Notice>}
      <div><Button variant="ghost" size="sm" disabled={busy} onClick={() => onManual("No problem, a CV is optional.")}>I do not have a CV</Button></div>
    </div>
  );
}
