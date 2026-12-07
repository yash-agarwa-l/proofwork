"use client";

import { useState } from "react";
import { Button, Field, Notice, Textarea } from "@/components/ui";
import { api } from "@/lib/api";

function useSave() {
  const [state, setState] = useState<{ kind: "idle" | "busy" | "saved" | "error"; message?: string }>({ kind: "idle" });
  const run = async (fn: () => Promise<unknown>, ok = "Saved") => {
    setState({ kind: "busy" });
    try { await fn(); setState({ kind: "saved", message: ok }); } catch (e) { setState({ kind: "error", message: (e as Error).message }); }
  };
  return { state, run };
}

function Story({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);
  const { state, run } = useSave();
  return (
    <div className="grid gap-3">
      <Field id="story" label="Story line" help="One sentence that sums you up, shown at the top of your proof pages. It can only use confirmed facts and proof that opens.">
        <Textarea id="story" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} className="min-h-20" />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={state.kind === "busy"} onClick={() => run(async () => setText((await api<{ text: string; usedFallback: boolean }>("/api/profile/story", { method: "POST" })).text), "Draft ready. Edit it, then save.")}>Draft one for me</Button>
        <Button disabled={state.kind === "busy"} onClick={() => run(() => api("/api/profile/story", { method: "PUT", body: { text } }))}>Save story line</Button>
      </div>
      {state.kind === "saved" && <p role="status" className="text-sm text-verified">{state.message}</p>}
      {state.kind === "error" && <Notice tone="flag">{state.message}</Notice>}
    </div>
  );
}

function Voice({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);
  const { state, run } = useSave();
  return (
    <div className="grid gap-3">
      <Field id="voice" label="Voice sample" help="Paste 1 to 3 short messages you wrote, separated by a blank line. Used for tone only, never for content. The text is sent to the AI provider when one is on.">
        <Textarea id="voice" value={text} onChange={(e) => setText(e.target.value)} maxLength={1500} />
      </Field>
      <div><Button disabled={state.kind === "busy"} onClick={() => run(() => api("/api/profile/voice", { method: "PUT", body: { text } }))}>Save voice sample</Button></div>
      {state.kind === "saved" && <p role="status" className="text-sm text-verified">Saved</p>}
      {state.kind === "error" && <Notice tone="flag">{state.message}</Notice>}
    </div>
  );
}

export function OptionalSection({ storyLine, voiceSample }: { storyLine: string; voiceSample: string }) {
  return (
    <details className="rounded-lg border bg-card p-4">
      <summary className="cursor-pointer text-sm font-medium">Optional: story line and voice sample</summary>
      <div className="mt-4 grid gap-8">
        <Story initial={storyLine} />
        <Voice initial={voiceSample} />
      </div>
    </details>
  );
}
