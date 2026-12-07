"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Button, Card, Field, Notice, Select, Textarea } from "@/components/ui";
import type { OutreachStatus } from "@/lib/contracts";
import { api } from "@/lib/api";
import { STATUS_LABEL } from "@/lib/labels";

export interface CardData {
  id: string;
  status: OutreachStatus;
  founderName: string;
  startupName: string;
  sentAt: string | null;
  simulated: boolean;
  lastEvent: string;
  realViews: number;
  nextStep: string;
  notes: string;
  followUp: string | null;
  options: OutreachStatus[];
  proof: { slug: string; url: string; revoked: boolean; expired: boolean } | null;
}

export function OutreachCard({ card }: { card: CardData }) {
  const router = useRouter();
  const [notes, setNotes] = useState(card.notes);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "flag" | "proof"; text: string } | null>(null);

  async function patch(body: Record<string, unknown>, done?: string) {
    setBusy(true);
    setMessage(null);
    try {
      await api(`/api/outreach/${card.id}/status`, { method: "PATCH", body });
      if (done) setMessage({ tone: "proof", text: done });
      router.refresh();
    } catch (e) {
      setMessage({ tone: "flag", text: e instanceof Error ? e.message : "Something went wrong. Try again." });
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!card.proof) return;
    try {
      await navigator.clipboard.writeText(card.proof.url);
      setMessage({ tone: "proof", text: "Link copied." });
    } catch {
      setMessage({ tone: "flag", text: `Could not copy. The link is ${card.proof.url}` });
    }
  }

  const id = `c-${card.id}`;
  const page = card.proof;
  return (
    <Card className="grid gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{card.founderName}</h3>
          <p className="text-sm text-muted">{card.startupName}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {card.status === "sending" && <Badge tone="caution">Sending</Badge>}
          {card.simulated && <Badge tone="caution">Simulated</Badge>}
          <Badge>{card.realViews} {card.realViews === 1 ? "view" : "views"}</Badge>
        </div>
      </div>

      <dl className="grid gap-1 text-sm">
        <div className="flex gap-2"><dt className="text-muted">Sent</dt><dd>{card.sentAt ?? "Not sent"}</dd></div>
        <div className="flex gap-2"><dt className="text-muted">Last event</dt><dd>{card.lastEvent}</dd></div>
        <div className="flex gap-2"><dt className="text-muted">Next</dt><dd>{card.nextStep}</dd></div>
        {card.followUp && <div className="flex gap-2"><dt className="text-muted">Follow-up</dt><dd>{card.followUp}</dd></div>}
      </dl>

      <Field id={`${id}-status`} label="Status">
        <Select id={`${id}-status`} value={card.status} disabled={busy || card.options.length === 0}
          onChange={(e) => void patch({ status: e.target.value })}>
          <option value={card.status}>{STATUS_LABEL[card.status]}</option>
          {card.options.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </Select>
      </Field>

      <Field id={`${id}-notes`} label="Notes">
        <Textarea id={`${id}-notes`} className="min-h-16" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)}
          onBlur={() => { if (notes !== card.notes) void patch({ notes }, "Notes saved."); }} />
      </Field>

      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/review/${card.id}`} className="text-sm font-medium underline underline-offset-4">Open email</Link>
        {card.followUp && <Link href={`/outreach/${card.id}`} className="text-sm font-medium underline underline-offset-4">Follow-up</Link>}
        {(card.status === "replied" || card.status === "meeting") && <Link href={`/outreach/${card.id}/prep`} className="text-sm font-medium underline underline-offset-4">Prep brief</Link>}
        {page && (
          <>
            <a href={`/p/${page.slug}?preview=1`} target="_blank" rel="noopener" className="text-sm font-medium underline underline-offset-4">Preview page</a>
            <Button size="sm" variant="secondary" onClick={() => void copy()}>Copy link</Button>
            {page.expired ? <Badge tone="caution">Link expired</Badge> : page.revoked ? (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void patch({ proofRevoked: false }, "Link is on again.")}>Turn link on</Button>
            ) : (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void patch({ proofRevoked: true }, "Link is off.")}>Turn off link</Button>
            )}
          </>
        )}
      </div>
      {page?.revoked && <p className="text-sm text-caution">The link is off. Anyone who opens it sees that the page is no longer available.</p>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </Card>
  );
}
