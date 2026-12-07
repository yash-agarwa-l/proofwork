"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Badge, BottomSheet, Button, Dialog, Input, Notice, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import type { OutreachDraft, Sentence } from "@/lib/contracts";
import { EMAIL_CLASS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";
import {
  classMeaning, isNoAddress, needsConfirmation, NO_ADDRESS_LABEL, sendExplanation, sendLabel, sendBlockers, sentenceState, writerLabel,
  type SendMode,
} from "./logic";
import { SentencePanel } from "./sentence-panel";
import { NotesCard, VariantCard, type Profiles } from "./side-cards";

export type { SendMode };
type SaveState = "saved" | "saving" | "error";

const query = "(min-width: 1024px)";
function useDesktop() {
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia(query); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

type Line = { sentence: Sentence; index: number };

/** The email as it will be read: greeting, body, ask, then the link, sign-off and name that the app adds. */
function layout(d: OutreachDraft) {
  const at = (kind: Sentence["kind"][]) => d.sentences.map((sentence, index) => ({ sentence, index })).filter((l) => kind.includes(l.sentence.kind));
  const greeting = at(["greeting"]);
  const middle = at(["body", "opinion"]);
  const ask = at(["ask"]);
  const signoff = at(["signoff"]);
  const last = ask.at(-1)?.sentence.text ?? middle.at(-1)?.sentence.text ?? greeting.at(-1)?.sentence.text ?? "";
  const afterAsk = last ? d.body.slice(d.body.indexOf(last) + last.length).trim() : d.body;
  const so = signoff[0]?.sentence.text;
  const cut = so ? afterAsk.indexOf(so) : -1;
  const before = cut >= 0 ? afterAsk.slice(0, cut).trim() : afterAsk;
  const after = cut >= 0 && so ? afterAsk.slice(cut + so.length).trim() : "";
  return { groups: [greeting, middle, ask] as Line[][], before, signoff, after };
}

const fmtIst = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) + " India time";

export function ReviewClient({ initial, mode, owner, proofLink, profiles }: { initial: OutreachDraft; mode: SendMode; owner: boolean; proofLink: string | null; profiles: Profiles }) {
  const [tab, setTab] = useState<"email" | "linkedin" | "x">("email");
  const [confirmFor, setConfirmFor] = useState<"send" | "schedule">("send");
  const [draft, setDraft] = useState(initial);
  const draftRef = useRef(initial);
  const [selected, setSelected] = useState<number | null>(null);
  const [save, setSave] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const [subject, setSubject] = useState(initial.subject);
  const [lost, setLost] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [sendNote, setSendNote] = useState<string | null>(null);
  const [sendProblems, setSendProblems] = useState<string[]>([]);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const sendingRef = useRef(false);
  const desktop = useDesktop();

  const editable = draft.status === "draft" || draft.status === "scheduled";
  const subjectDirty = editable && subject !== draft.subject;
  const unsaved = save !== "saved" || subjectDirty;

  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const accept = useCallback((d: OutreachDraft) => { draftRef.current = d; setDraft(d); }, []);

  /** One request at a time, in order, so quick edits cannot overwrite each other. */
  const run = useCallback(async (fn: () => Promise<OutreachDraft>): Promise<OutreachDraft | null> => {
    setSave("saving"); setError(null); setBusy(true);
    const job = queue.current.then(fn);
    queue.current = job.catch(() => undefined);
    try {
      const d = await job;
      accept(d); setSave("saved");
      return d;
    } catch (e) {
      setSave("error"); setError((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }, [accept]);

  const patch = useCallback((body: { subject?: string; sentences?: Array<{ text: string; kind?: Sentence["kind"]; factIds?: string[] }> }) =>
    run(() => api<OutreachDraft>(`/api/outreach/${draftRef.current.id}`, { method: "PATCH", body })), [run]);

  const current = () => draftRef.current.sentences;
  const withSentence = (i: number, change: Partial<Sentence> & { dropIds?: boolean }) =>
    current().map((s, j) => {
      if (j !== i) return { text: s.text, kind: s.kind, factIds: s.factIds };
      return change.dropIds ? { text: change.text ?? s.text, kind: s.kind } : { text: change.text ?? s.text, kind: change.kind ?? s.kind, factIds: change.factIds ?? s.factIds };
    });

  const saveSubject = (value: string) => {
    if (value === draftRef.current.subject) return;
    void patch({ subject: value });
  };

  async function doSend(confirmRisk: boolean) {
    if (sendingRef.current) return;
    sendingRef.current = true; setBusy(true); setError(null); setSendProblems([]); setConfirm(null);
    try {
      if (subjectDirty) {
        const saved = await patch({ subject });
        if (!saved) return;
      }
      const res = await fetch(`/api/outreach/${draftRef.current.id}/send`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmRisk }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (data?.code === "needs_confirmation") { setConfirm(data.error); return; }
        if (data?.code === "already_sent") { const d = await api<OutreachDraft>(`/api/outreach/${draftRef.current.id}`); accept(d); return; }
        setSendProblems(Array.isArray(data?.problems) ? data.problems : []);
        setError(data?.error ?? "The email was not sent. Try again.");
        return;
      }
      setSendNote(res.headers.get("x-send-note"));
      accept(data as OutreachDraft);
      setSelected(null);
    } catch {
      setError("The email was not sent. Check your connection and try again.");
    } finally {
      sendingRef.current = false; setBusy(false);
    }
  }

  async function doSchedule(confirmRisk: boolean) {
    if (sendingRef.current) return;
    sendingRef.current = true; setBusy(true); setError(null); setSendProblems([]); setConfirm(null);
    try {
      if (subjectDirty && !(await patch({ subject }))) return;
      const res = await fetch(`/api/outreach/${draftRef.current.id}/schedule`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmRisk }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (data?.code === "needs_confirmation") { setConfirmFor("schedule"); setConfirm(data.error); return; }
        setSendProblems(Array.isArray(data?.problems) ? data.problems : []);
        setError(data?.error ?? "The email was not scheduled. Try again.");
        return;
      }
      accept(data as OutreachDraft);
    } catch { setError("The email was not scheduled. Check your connection and try again."); } finally { sendingRef.current = false; setBusy(false); }
  }
  async function cancelSchedule() {
    setBusy(true); setError(null);
    try { accept(await api<OutreachDraft>(`/api/outreach/${draftRef.current.id}/schedule`, { method: "DELETE" })); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const reloadDraft = async () => { accept(await api<OutreachDraft>(`/api/outreach/${draftRef.current.id}`)); };

  const blockers = sendBlockers(draft, mode, owner);
  const risk = needsConfirmation(draft);
  const onSend = () => { setConfirmFor("send"); if (risk) setConfirm(risk); else void doSend(false); };
  const onSchedule = () => { setConfirmFor("schedule"); if (risk) setConfirm(risk); else void doSchedule(false); };
  const label = sendLabel(mode);
  const lintWarnings = draft.lint.warnings;
  const sel = selected !== null ? draft.sentences[selected] : undefined;
  const select = (i: number) => { setTab("email"); setSelected(i); };

  const panel = editable && selected !== null && sel ? (
    <SentencePanel
      key={`${selected}:${sel.text}`}
      index={selected} sentence={sel} state={sentenceState(draft, selected)} facts={draft.facts} lostSources={lost === sel.text}
      busy={busy}
      onClose={() => setSelected(null)}
      onEdit={(text) => { void patch({ sentences: withSentence(selected, { text, dropIds: true }) }).then((d) => { if (d) setLost(text); }); }}
      onFacts={(ids) => { void patch({ sentences: withSentence(selected, { factIds: ids }) }).then(() => setLost(null)); }}
      onOpinion={(on) => { void patch({ sentences: withSentence(selected, { kind: on ? "opinion" : "body" }) }); }}
      onRegenerate={() => { void run(() => api<OutreachDraft>(`/api/outreach/${draftRef.current.id}/regenerate`, { method: "POST", body: { sentenceIndex: selected } })); }}
      onDelete={() => { const i = selected; setSelected(null); void patch({ sentences: current().filter((_, j) => j !== i).map((s) => ({ text: s.text, kind: s.kind, factIds: s.factIds })) }); }}
    />
  ) : null;

  const { groups, before, signoff, after } = layout(draft);
  const sentenceButton = ({ sentence, index }: Line) => {
    const st = sentenceState(draft, index);
    const isSel = selected === index;
    const text = (
      <>
        <span className={cn(st.type === "sourced" && "sourced", st.type === "flagged" && "unsourced")}>{sentence.text}</span>
        <span className="sr-only">
          {st.type === "sourced" && ` (sourced, ${st.count} ${st.count === 1 ? "fact" : "facts"})`}
          {st.type === "flagged" && ` (flagged: ${st.reason})`}
          {st.type === "opinion" && " (your opinion)"}
        </span>
      </>
    );
    return (
      <span key={index}>
        <button
          type="button" aria-pressed={isSel} onClick={() => setSelected(isSel ? null : index)}
          className={cn(
            "rounded-sm text-left align-baseline hover:bg-ink/5",
            st.type === "opinion" && "text-muted",
            isSel && "bg-highlight-soft outline-2 outline-offset-2 outline-ink",
          )}
        >{text}</button>
        {st.type === "flagged" && <span aria-hidden className="mx-1 text-sm text-danger">(no source or unsupported)</span>}
        {st.type === "opinion" && <span aria-hidden className="mx-1 text-sm text-muted">(opinion)</span>}{" "}
      </span>
    );
  };

  const address = draft.toAddress && !isNoAddress(draft.toAddress) ? draft.toAddress : null;
  const href = draft.proofSlug ? `/p/${draft.proofSlug}?preview=1` : null;
  const cannot = busy || blockers.length > 0;

  const describedBy = blockers.length > 0 ? (desktop ? "send-blockers" : "send-summary send-blockers") : "send-note";
  const sendButton = (
    <Button className="w-full" size="lg" disabled={cannot} aria-describedby={describedBy} onClick={onSend}>
      {busy && save !== "saving" ? "Working…" : label}
    </Button>
  );
  const reasons = (
    <div id="send-blockers" className="text-sm">
      {blockers.length > 0 ? (
        <>
          <p className="font-medium text-danger">Sending is off. {blockers.length === 1 ? "One thing to fix" : `${blockers.length} things to fix`}:</p>
          <ul className="mt-1 grid divide-y">
            {blockers.map((b, i) => (
              <li key={i} className="py-1">
                {b.sentence !== undefined
                  ? <button type="button" className="min-h-10 w-full text-left underline underline-offset-2" onClick={() => select(b.sentence!)}>{b.text}</button>
                  : <span className="block py-2">{b.text}</span>}
              </li>
            ))}
          </ul>
        </>
      ) : <p className="font-medium text-verified">Ready to send. Every sentence has its proof.</p>}
      {lintWarnings.length > 0 && (
        <div className="mt-3">
          <p className="font-medium">Worth a look</p>
          <ul className="mt-1 list-disc pl-5">{lintWarnings.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
        </div>
      )}
    </div>
  );
  const schedule = draft.status === "scheduled" && draft.scheduledFor ? (
    <div className="grid gap-2 border-t pt-3 text-sm">
      <p>Scheduled for <span className="font-mono">{fmtIst(draft.scheduledFor)}</span>.</p>
      <Button variant="secondary" disabled={busy} onClick={() => void cancelSchedule()}>Cancel schedule</Button>
    </div>
  ) : (
    <div className="grid gap-1 border-t pt-3">
      <Button variant="secondary" disabled={cannot} aria-describedby={blockers.length > 0 ? "send-blockers" : "schedule-note"} onClick={onSchedule}>Send at a good time</Button>
      <p id="schedule-note" className="text-sm text-muted">Sends on the next weekday between 09:30 and 11:00 India time. You can cancel until then.</p>
    </div>
  );
  const sendNoteEl = <p id="send-note" className="text-sm text-muted">{sendExplanation(mode)}</p>;
  const sendBlock = editable ? (
    <section aria-label="Send" className="grid gap-3">
      <div className="grid gap-2">{sendButton}{sendNoteEl}</div>
      {reasons}
      {schedule}
    </section>
  ) : null;

  const subjectOptions = editable && (
    <details className="group border-b px-4 py-2 text-sm sm:px-8">
      <summary className="flex min-h-10 items-center text-muted">Other subject lines ({draft.subjectOptions.length})</summary>
      <div role="group" aria-label="Subject options" className="grid gap-1 pb-2">
        {draft.subjectOptions.map((o) => (
          <label key={o} className="flex min-h-10 items-center gap-2">
            <input type="radio" name="subject" checked={subject === o} disabled={busy} onChange={() => { setSubject(o); saveSubject(o); }} />
            <span>{o}</span>
          </label>
        ))}
      </div>
    </details>
  );

  const row = "grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-2 border-b px-4 py-2 sm:px-8";
  const letter = (
    <article aria-label="The email" className="rounded-sm border border-ink/10 bg-card shadow-sm">
      <dl className="text-[15px]">
        <div className={row}><dt className="text-muted">From</dt><dd className="font-mono text-[13px] break-words">{editable ? "You, address set when sent" : draft.sentMessage?.from ?? "Your address"}</dd></div>
        <div className={row}>
          <dt className="text-muted">To</dt>
          <dd className="font-mono text-[13px]">
            <span className="break-all">{address ?? NO_ADDRESS_LABEL}</span>
            <span className="mt-1 flex flex-wrap items-center gap-2 font-sans">
              {draft.emailClass && <Badge tone={draft.emailClass === "verified" ? "verified" : draft.emailClass === "invalid" ? "danger" : "highlight"}>{EMAIL_CLASS_LABEL[draft.emailClass]}</Badge>}
              {draft.catchAll === true && <Badge tone="highlight">Catch-all domain</Badge>}
              <span className="text-sm text-muted">{classMeaning(draft.emailClass, draft.catchAll, Boolean(address))}</span>
            </span>
          </dd>
        </div>
        <div className={row}>
          <dt className="text-muted"><label htmlFor="subject">Subject</label></dt>
          <dd>{editable
            ? <Input id="subject" value={subject} maxLength={300} onChange={(e) => setSubject(e.target.value)} onBlur={() => saveSubject(subject)} className="border-transparent bg-transparent px-2 text-base font-medium hover:border-ink/25" />
            : <span className="font-medium">{draft.subject}</span>}</dd>
        </div>
      </dl>
      {subjectOptions}
      <div className="grid gap-4 px-4 py-6 text-[17px] leading-8 sm:px-8 sm:py-8">
        {editable ? (
          <>
            {groups.map((g, i) => g.length > 0 && <p key={i}>{g.map(sentenceButton)}</p>)}
            {before && <p className="whitespace-pre-line break-words">{before}</p>}
            {signoff.length > 0 && <p>{signoff.map(sentenceButton)}</p>}
            {after && <p className="whitespace-pre-line">{after}</p>}
          </>
        ) : <p className="whitespace-pre-line break-words">{draft.sentMessage?.text ?? draft.body}</p>}
      </div>
    </article>
  );

  const panelHint = (
    <p className="text-sm text-muted">Select a highlighted sentence in the letter to see the facts it comes from. Select a wavy one to see what is wrong.</p>
  );

  return (
    <div>
      <header className="mb-6">
        <p className="text-sm text-muted"><Link href="/outreach" className="underline">Outreach</Link> / Review</p>
        <h1 className="mt-1 text-5xl sm:text-6xl">{editable ? "Email" : "Sent email"} to {draft.founderName} at {draft.startupName}</h1>
        <p className="mt-2 text-sm text-muted" aria-live="polite" role="status">
          {!editable ? "Sent emails cannot be changed."
            : save === "saving" ? "Saving…" : save === "error" ? "Not saved." : subjectDirty ? "Subject not saved yet." : "All changes saved."}
          {editable && <span> {blockers.length > 0 ? `${blockers.length} ${blockers.length === 1 ? "problem stops" : "problems stop"} sending.` : "Nothing stops sending."}</span>}
        </p>
      </header>

      {error && <Notice tone="flag" className="mb-4">{error}{sendProblems.length > 0 && (
        <ul className="mt-2 list-disc pl-5">{sendProblems.map((p, i) => <li key={i}>{p}</li>)}</ul>
      )}</Notice>}

      {!editable ? (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 content-start gap-4">{letter}</div>
          <SentCard draft={draft} note={sendNote} href={href} />
        </div>
      ) : (
        <>
          <div role="tablist" aria-label="Channel" className="mb-4 flex gap-1 border-b">
            {([["email", "Email"], ["linkedin", "LinkedIn"], ["x", "X"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="channel-panel"
                onClick={() => { setTab(k); setSelected(null); }}
                className={cn("-mb-px min-h-10 border-b-2 px-4 text-sm font-medium", tab === k ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink")}>{l}</button>
            ))}
          </div>

          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div role="tabpanel" id="channel-panel" aria-labelledby={`tab-${tab}`} className="grid min-w-0 content-start gap-4">
              {tab !== "email" && <VariantCard draft={draft} channel={tab} proofUrl={proofLink} profile={tab === "x" ? profiles.x : profiles.linkedin} />}
              {tab === "email" && <>
                {letter}
                <ul className="micro flex flex-wrap gap-x-6 gap-y-1 text-muted" aria-label="Key">
                  <li><span className="sourced">Highlighted</span> is tied to a fact</li>
                  <li><span className="unsourced">Wavy line</span> has no source or is unsupported</li>
                  <li>Plain grey is your opinion</li>
                </ul>
                <div className="grid divide-y border-y">
                  <details className="py-1">
                    <summary className="flex min-h-10 items-center font-medium">Use something they wrote</summary>
                    <div className="pb-3"><NotesCard founderId={draft.founderId} facts={draft.facts} onChanged={reloadDraft} /></div>
                  </details>
                  <div className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <p className="text-sm text-muted">{writerLabel(draft.provider)}</p>
                    <Button variant="secondary" disabled={busy} onClick={() => {
                      if (window.confirm("Write the whole email again? Your edits will be replaced.")) { setSelected(null); void run(() => api<OutreachDraft>(`/api/outreach/${draftRef.current.id}/regenerate`, { method: "POST", body: {} })).then((d) => { if (d) setSubject(d.subject); }); }
                    }}>Write the whole email again</Button>
                  </div>
                </div>
              </>}
            </div>

            <aside aria-label="Proof and send" className="grid content-start gap-6 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto">
              {desktop && tab === "email" && (
                <section aria-label="Selected sentence" className="rounded-sm border border-ink/10 bg-card p-4 shadow-sm">
                  {panel ? <><h2 className="mb-3 font-display text-3xl">Sentence {selected! + 1} is selected</h2>{panel}</> : <><h2 className="mb-2 font-display text-3xl">Proof</h2>{panelHint}</>}
                </section>
              )}
              {desktop && <div className="rounded-sm border border-ink/10 bg-card p-4 shadow-sm">{sendBlock}</div>}
            </aside>
          </div>

          {!desktop && (
            <div className="sticky bottom-0 -mx-4 mt-6 grid gap-1 border-t bg-card px-4 py-3 sm:-mx-6 sm:px-6">
              <details className="text-sm">
                <summary id="send-summary" className={cn("flex min-h-10 items-center font-medium", blockers.length > 0 ? "text-danger" : "text-verified")}>
                  {blockers.length > 0 ? `${blockers.length} ${blockers.length === 1 ? "problem stops" : "problems stop"} sending` : "Ready to send"}
                  {lintWarnings.length > 0 && <span className="ml-2 font-normal text-muted">and {lintWarnings.length} to look at</span>}
                </summary>
                <div className="grid max-h-[40dvh] gap-3 overflow-y-auto pb-3">{reasons}{sendNoteEl}{schedule}</div>
              </details>
              {sendButton}
            </div>
          )}
        </>
      )}

      {!desktop && editable && (
        <BottomSheet open={selected !== null && Boolean(sel) && tab === "email"} onOpenChange={(o) => { if (!o) setSelected(null); }} title={selected !== null ? `Sentence ${selected + 1}` : "Sentence"}>
          {panel}
        </BottomSheet>
      )}

      <Dialog open={confirm !== null} onOpenChange={(o) => { if (!o) setConfirm(null); }} title="Send anyway?" description={confirm ?? undefined}>
        <p className="mb-4 text-sm">
          {mode.demo ? (mode.transport === "gmail" ? "In demo mode this goes to your own inbox, not to the founder." : "Nothing will be delivered.")
            : "If the address is wrong, the email may bounce and hurt your sender reputation."}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void (confirmFor === "schedule" ? doSchedule(true) : doSend(true))}>{confirmFor === "schedule" ? "Schedule anyway" : `${label} anyway`}</Button>
          <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
        </div>
      </Dialog>
    </div>
  );
}

function SentCard({ draft, note, href }: { draft: OutreachDraft; note: string | null; href: string | null }) {
  const m = draft.sentMessage;
  const simulated = draft.sentVia === "simulated";
  return (
    <section aria-label="What happened" className="grid content-start gap-4">
      <h2 className="font-display text-3xl">What happened</h2>
      <p><StatusBadge status={draft.status} /></p>
      {draft.status === "sending" ? <Notice tone="caution">This email is being sent, or was sent and not yet saved. Do not send it again. Check Outreach in a minute.</Notice> : (
        <Notice tone={simulated ? "caution" : "verified"}>
          {simulated ? "Simulated: nothing was delivered. This is exactly what would have been sent." : "Delivered to your demo inbox. The founder did not receive it."}
          {note && ` ${note}`}
        </Notice>
      )}
      {m && (
        <dl className="grid gap-2 border-y py-3 text-sm">
          <div><dt className="text-muted">Sent to</dt><dd className="font-mono text-[13px] break-all">{m.to}</dd></div>
          <div><dt className="text-muted">Meant for</dt><dd className="font-mono text-[13px] break-all">{isNoAddress(m.intendedTo) ? NO_ADDRESS_LABEL : m.intendedTo}</dd></div>
        </dl>
      )}
      <h3 className="font-display text-2xl">Next steps</h3>
      <ul className="grid divide-y border-y">
        <li><Link href={`/outreach/${draft.id}`} className="flex min-h-10 items-center underline underline-offset-2">Follow it in Outreach</Link></li>
        <li><Link href={`/outreach/${draft.id}/prep`} className="flex min-h-10 items-center underline underline-offset-2">Prepare for a reply</Link></li>
        {href && <li><Link href={href} className="flex min-h-10 items-center underline underline-offset-2">Preview the proof page</Link></li>}
        <li><Link href="/matches" className="flex min-h-10 items-center underline underline-offset-2">Write to another founder</Link></li>
      </ul>
    </section>
  );
}
