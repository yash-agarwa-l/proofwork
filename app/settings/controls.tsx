"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Dialog, Field, Input, Notice } from "@/components/ui";
import { api } from "@/lib/api";

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function run(action: () => Promise<unknown>, after: () => void = () => router.refresh()) {
    setBusy(true);
    setError(undefined);
    try { await action(); after(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return { busy, error, run, router };
}

export function OwnerSignIn({ owner }: { owner: boolean }) {
  const { busy, error, run } = useAction();
  const [passcode, setPasscode] = useState("");
  if (owner) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">You can see full addresses, delete founders and edit the do-not-contact list.</p>
        <Button variant="secondary" disabled={busy} onClick={() => run(() => api("/api/owner", { method: "DELETE" }))}>Sign out</Button>
      </div>
    );
  }
  const submit = (e: FormEvent) => { e.preventDefault(); void run(async () => { await api("/api/owner", { method: "POST", body: { passcode } }); setPasscode(""); }); };
  return (
    <form onSubmit={submit} className="grid gap-3">
      <Field id="passcode" label="Passcode" error={error} help="Only the person running this app needs this.">
        <Input id="passcode" type="password" autoComplete="off" required value={passcode} onChange={(e) => setPasscode(e.target.value)} />
      </Field>
      <Button type="submit" variant="secondary" className="justify-self-start" disabled={busy}>Sign in as owner</Button>
    </form>
  );
}

export function SuppressionList({ items }: { items: { value: string; reason: string | null }[] }) {
  const { busy, error, run } = useAction();
  const [value, setValue] = useState("");
  const submit = (e: FormEvent) => { e.preventDefault(); void run(async () => { await api("/api/suppression", { method: "POST", body: { value } }); setValue(""); }); };
  return (
    <>
      <form onSubmit={submit} className="grid gap-3">
        <Field id="suppress" label="Email address or domain" error={error}><Input id="suppress" required value={value} onChange={(e) => setValue(e.target.value)} placeholder="name@company.com" /></Field>
        <Button type="submit" variant="secondary" className="justify-self-start" disabled={busy}>Add to list</Button>
      </form>
      {items.length === 0 ? <p className="text-sm text-muted">No one is on this list.</p> : (
        <ul className="divide-y text-sm">
          {items.map((s) => (
            <li key={s.value} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 break-words">{s.value}{s.reason && <span className="block text-muted">{s.reason}</span>}</span>
              <Button size="sm" variant="ghost" disabled={busy} aria-label={`Remove ${s.value}`} onClick={() => run(() => api("/api/suppression", { method: "DELETE", body: { value: s.value } }))}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function DeleteMyData() {
  const { busy, error, run, router } = useAction();
  const [open, setOpen] = useState(false);
  return (
    <>
      <p className="text-sm text-muted">Your profile is visible only in this browser. Proof pages are visible to anyone with their link.</p>
      <Button variant="secondary" className="justify-self-start" onClick={() => setOpen(true)}>Delete all my data</Button>
      <Dialog open={open} onOpenChange={setOpen} title="Delete all your data?" description="This removes your CV text, facts, proof, drafts and proof pages. It cannot be undone.">
        {error && <Notice tone="flag" className="mb-4">{error}</Notice>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setOpen(false)}>Keep my data</Button>
          <Button variant="danger" disabled={busy} onClick={() => run(() => api("/api/privacy", { method: "DELETE" }), () => { router.push("/"); router.refresh(); })}>Delete all my data</Button>
        </div>
      </Dialog>
    </>
  );
}
