"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Button, Card, Field, Notice, Select, StatusBadge, Textarea } from "@/components/ui";
import type { OutreachStatus } from "@/lib/contracts";
import { api } from "@/lib/api";
import { STATUS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";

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
  /** A follow-up is ready or drafted. */
  followUpDue: boolean;
  options: OutreachStatus[];
  proof: { slug: string; url: string; revoked: boolean; expired: boolean } | null;
}

const textLink = "inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4";

export function OutreachCard({ card, showStatus = false }: { card: CardData; showStatus?: boolean }) {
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
    <Card className="grid gap-3 p-4 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold break-words">{card.founderName}</h3>
          <p className="text-sm text-muted break-words">{card.startupName}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {showStatus && <StatusBadge status={card.status} />}
          {card.status === "sending" && <Badge tone="highlight">Sending</Badge>}
          {card.simulated && <Badge tone="highlight">Simulated</Badge>}
        </div>
      </div>

      <p className="font-medium">{card.nextStep}</p>
      {card.followUp && (
        <p className={cn("text-sm", card.followUpDue ? "rounded-sm bg-highlight px-2 py-1" : "text-muted")}>
          {card.followUp} <Link href={`/outreach/${card.id}`} className="font-medium underline underline-offset-4">Open follow-up</Link>
        </p>
      )}

      <p className="font-mono text-[13px] leading-snug text-muted">
        {card.lastEvent}
        <br />
        <span className="text-ink">{card.realViews} {card.realViews === 1 ? "view" : "views"}</span>
      </p>

      {card.options.length > 0 && (
      <Field id={`${id}-status`} label="Status">
        <Select id={`${id}-status`} value={card.status} disabled={busy}
          onChange={(e) => void patch({ status: e.target.value })}>
          <option value={card.status}>{STATUS_LABEL[card.status]}</option>
          {card.options.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </Select>
      </Field>
      )}

      <div className="flex flex-wrap items-center gap-x-4">
        <Link href={`/review/${card.id}`} className={textLink}>Open email</Link>
        {(card.status === "replied" || card.status === "meeting") && <Link href={`/outreach/${card.id}/prep`} className={textLink}>Prep brief</Link>}
        {page && <a href={`/p/${page.slug}?preview=1`} target="_blank" rel="noopener" className={textLink}>Preview page</a>}
      </div>

      <details className="group border-t pt-1">
        <summary className="flex min-h-10 items-center text-sm font-medium">Notes{page ? " and link" : ""}</summary>
        <div className="grid gap-3 pb-1">
          <Field id={`${id}-notes`} label="Notes">
            <Textarea id={`${id}-notes`} className="min-h-16" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)}
              onBlur={() => { if (notes !== card.notes) void patch({ notes }, "Notes saved."); }} />
          </Field>
          {page && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => void copy()}>Copy link</Button>
              {page.expired ? <Badge tone="highlight">Link expired</Badge> : page.revoked ? (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void patch({ proofRevoked: false }, "Link is on again.")}>Turn link on</Button>
              ) : (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void patch({ proofRevoked: true }, "Link is off.")}>Turn off link</Button>
              )}
            </div>
          )}
        </div>
      </details>
      {page?.revoked && <p className="text-sm">The link is off. Anyone who opens it sees that the page is no longer available.</p>}
      {message && <Notice tone={message.tone === "proof" ? "verified" : "danger"}>{message.text}</Notice>}
    </Card>
  );
}
