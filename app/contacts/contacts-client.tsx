"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Empty, Field, Input, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import type { ContactView } from "@/lib/warmpath/match";

interface Preview { added: number; duplicates: number; skipped: number; sample: { name: string; college: string | null; company: string | null; community: string | null }[] }

export function ContactsClient({ initial }: { initial: ContactView[] }) {
  const router = useRouter();
  const [contacts, setContacts] = useState(initial);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", college: "", company: "", community: "" });

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong. Try again."); } finally { setBusy(false); }
  };
  const reload = async () => { setContacts((await api<{ contacts: ContactView[] }>("/api/contacts")).contacts); router.refresh(); };
  const upload = (save: boolean) => {
    const body = new FormData();
    body.set("file", file!);
    if (save) body.set("save", "true");
    return api<Preview>("/api/contacts/import", { method: "POST", body });
  };

  return (
    <div className="grid gap-6">
      <Notice>Contacts are other people’s details. They are only visible in this browser, they are never sent to a founder, and you can delete them all at any time.</Notice>
      {error && <Notice tone="flag">{error}</Notice>}

      <section aria-labelledby="imp-h" className="grid gap-3">
        <h2 id="imp-h" className="text-xl font-semibold">Import a CSV</h2>
        <p className="text-sm text-muted">Columns: name, college, company, community. LinkedIn’s Connections.csv works too: only names and companies are read, and email addresses are never stored. Up to 1 MB and 2000 rows.</p>
        <Field id="csv" label="CSV file"><Input id="csv" type="file" accept=".csv,text/csv" className="h-auto py-2" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(undefined); }} /></Field>
        <div><Button variant="secondary" disabled={!file || busy} onClick={() => run(async () => setPreview(await upload(false)))}>Preview</Button></div>
        {preview && (
          <div className="grid gap-2 text-sm" role="status">
            <p><strong>{preview.added}</strong> new, <strong>{preview.duplicates}</strong> already saved, <strong>{preview.skipped}</strong> skipped (no name).</p>
            {preview.sample.length > 0 && <ul className="list-disc pl-5 font-mono text-[13px] text-muted">{preview.sample.map((s, i) => <li key={i}>{[s.name, s.company, s.college, s.community].filter(Boolean).join(", ")}</li>)}</ul>}
            <div><Button disabled={busy || preview.added === 0} onClick={() => run(async () => { await upload(true); setPreview(undefined); setFile(null); await reload(); })}>Save {preview.added} contacts</Button></div>
          </div>
        )}
      </section>

      <section aria-labelledby="add-h" className="border-t pt-6">
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api("/api/contacts", { method: "POST", body: form }); setForm({ name: "", college: "", company: "", community: "" }); await reload(); }); }}>
          <h2 id="add-h" className="text-xl font-semibold sm:col-span-2">Add one person</h2>
          {(["name", "college", "company", "community"] as const).map((k) => (
            <Field key={k} id={`c-${k}`} label={k[0]!.toUpperCase() + k.slice(1)}>
              <Input id={`c-${k}`} value={form[k]} required={k === "name"} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
            </Field>
          ))}
          <div className="sm:col-span-2"><Button type="submit" disabled={busy}>Add contact</Button></div>
        </form>
      </section>

      {contacts.length === 0 ? <Empty title="No contacts yet" action={<Button variant="secondary" onClick={() => document.getElementById("csv")?.focus()}>Choose a CSV file</Button>}>Import a file or add someone above. Contacts let us look for a warm intro before a cold email.</Empty> : (
        <section aria-labelledby="list-h" className="grid gap-3 border-t pt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="list-h" className="text-xl font-semibold">{contacts.length} saved</h2>
            <Button variant="secondary" disabled={busy} onClick={() => { if (confirm("Delete all contacts?")) void run(async () => { await api("/api/contacts", { method: "DELETE" }); await reload(); }); }}>Delete all contacts</Button>
          </div>
          <ul className="divide-y border-y">
            {contacts.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span><span className="font-medium">{c.name}</span> <span className="font-mono text-[13px] text-muted">{[c.company, c.college, c.community].filter(Boolean).join(", ")}</span></span>
                <Button variant="ghost" aria-label={`Delete ${c.name}`} disabled={busy} onClick={() => run(async () => { await api(`/api/contacts/${c.id}`, { method: "DELETE" }); await reload(); })}>Delete</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
