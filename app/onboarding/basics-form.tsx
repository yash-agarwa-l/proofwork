"use client";

import { useState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import type { BasicsDto } from "@/lib/intake/schemas";

export function BasicsForm({ initial, onSaved }: { initial: BasicsDto; onSaved: (b: BasicsDto) => void }) {
  const [v, setV] = useState(initial);
  const [state, setState] = useState<{ kind: "idle" | "saving" | "saved" | "error"; message?: string }>({ kind: "idle" });
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setState({ kind: "saving" });
    try { const saved = await api<BasicsDto>("/api/profile/basics", { method: "PUT", body: v }); onSaved(saved); setState({ kind: "saved" }); } catch (err) { setState({ kind: "error", message: (err as Error).message }); }
  }
  const set = (k: keyof BasicsDto) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <form onSubmit={save} className="grid gap-4 sm:max-w-md">
      <Field id="full-name" label="Full name"><Input id="full-name" value={v.fullName} onChange={set("fullName")} required maxLength={120} autoComplete="name" /></Field>
      <Field id="email" label="Email" help="Shown on your proof pages, so a founder can write back. Leave it empty to hide it."><Input id="email" type="email" value={v.email} onChange={set("email")} maxLength={200} autoComplete="email" /></Field>
      <Field id="headline" label="Headline" help="For example: Backend engineer, final year."><Input id="headline" value={v.headline} onChange={set("headline")} maxLength={140} /></Field>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={state.kind === "saving"}>{state.kind === "saving" ? "Saving" : "Save basics"}</Button>
        {state.kind === "saved" && <span role="status" className="text-sm text-verified">Saved</span>}
      </div>
      {state.kind === "error" && <Notice tone="flag">{state.message}</Notice>}
    </form>
  );
}
