"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Badge, Button, Card, Dialog, Input, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import type { OutreachDraft, Sentence } from "@/lib/contracts";
import { EMAIL_CLASS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";
import {
  blockingProblems, classMeaning, isNoAddress, needsConfirmation, NO_ADDRESS_LABEL, sendExplanation, sendLabel, sentenceState, writerLabel,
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

  const problems = blockingProblems(draft);
  const risk = needsConfirmation(draft);
  const onSend = () => { setConfirmFor("send"); if (risk) setConfirm(risk); else void doSend(false); };
  const onSchedule = () => { setConfirmFor("schedule"); if (risk) setConfirm(risk); else void doSchedule(false); };
  const label = sendLabel(mode);
  const lintErrors = draft.lint.errors;
  const lintWarnings = draft.lint.warnings;
  const sel = selected !== null ? draft.sentences[selected] : undefined;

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
        {sentence.text}
        <span className="sr-only">
          {st.type === "sourced" && ` (sourced, ${st.count} ${st.count === 1 ? "fact" : "facts"})`}
          {st.type === "flagged" && ` (flagged: ${st.reason})`}
          {st.type === "opinion" && " (your opinion)"}
        </span>
      </>
    );
    const tag = st.type === "flagged" ? "no source or unsupported" : st.type === "opinion" ? "opinion" : null;
    if (!editable) return <span key={index}>{sentence.text} </span>;
    return (
      <span key={index}>
        <button
          type="button" aria-pressed={isSel} onClick={() => setSelected(isSel ? null : index)}
          className={cn(
            "rounded-sm text-left align-baseline hover:bg-ink/5",
            st.type === "sourced" && "sourced", st.type === "flagged" && "unsourced", st.type === "opinion" && "text-muted",
            isSel && "bg-verified-soft",
          )}
        >{text}</button>
        {tag && <span aria-hidden className={cn("mx-1 text-xs", st.type === "flagged" ? "text-danger" : "text-muted")}>[{tag}]</span>}{" "}
      </span>
    );
  };

  const address = draft.toAddress && !isNoAddress(draft.toAddress) ? draft.toAddress : null;
  const href = draft.proofSlug ? `/p/${draft.proofSlug}?preview=1` : null;

  return (
    <div>
      <header className="mb-6">
        <p className="text-sm text-muted"><Link href="/outreach" className="underline">Outreach</Link> / Review</p>
        <h1 className="mt-1 text-3xl font-semibold">Email to {draft.founderName} at {draft.startupName}</h1>
        <p className="mt-2 text-sm text-muted" aria-live="polite" role="status">
          {!editable ? "Sent emails cannot be changed."
            : save === "saving" ? "Saving…" : save === "error" ? "Not saved." : subjectDirty ? "Subject not saved yet." : "All changes saved."}
        </p>
      </header>

      {error && <Notice tone="flag" className="mb-4">{error}{sendProblems.length > 0 && (
        <ul className="mt-2 list-disc pl-5">{sendProblems.map((p, i) => <li key={i}>{p}</li>)}</ul>
      )}</Notice>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 gap-6">
          {!editable && (
            <SentCard draft={draft} note={sendNote} href={href} />
          )}

          <Card>
            <h2 className="mb-3 text-lg font-semibold">Subject</h2>
            {editable ? (
              <div className="grid gap-3">
                <div role="group" aria-label="Subject options" className="grid gap-2">
                  {draft.subjectOptions.map((o) => (
                    <label key={o} className="flex items-start gap-2 text-sm">
                      <input type="radio" name="subject" className="mt-1" checked={subject === o} disabled={busy}
                        onChange={() => { setSubject(o); saveSubject(o); }} />
                      <span>{o}</span>
                    </label>
                  ))}
                </div>
                <div className="grid gap-1.5">
                  <label htmlFor="subject" className="text-sm font-medium">Or write your own</label>
                  <Input id="subject" value={subject} maxLength={300} onChange={(e) => setSubject(e.target.value)} onBlur={() => saveSubject(subject)} />
                </div>
              </div>
            ) : <p>{draft.subject}</p>}
          </Card>

          <div role="tablist" aria-label="Channel" className="flex gap-1 border-b">
            {([["email", "Email"], ["linkedin", "LinkedIn"], ["x", "X"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="channel-panel"
                onClick={() => { setTab(k); setSelected(null); }}
                className={cn("-mb-px border-b-2 px-4 py-2 text-sm font-medium", tab === k ? "border-verified text-verified" : "border-transparent text-muted hover:text-ink")}>{l}</button>
            ))}
          </div>
          <div role="tabpanel" id="channel-panel" aria-labelledby={`tab-${tab}`} className="grid gap-6">
          {tab !== "email" && <VariantCard draft={draft} channel={tab} proofUrl={proofLink} profile={tab === "x" ? profiles.x : profiles.linkedin} />}
          {tab === "email" && <>
          <Card>
            <h2 className="mb-1 text-lg font-semibold">Email</h2>
            {editable && <p className="mb-4 text-sm text-muted">Select a sentence to see where it comes from and to change it.</p>}
            <div className="grid gap-4 leading-relaxed">
              {editable ? (
                <>
                  {groups.map((g, i) => g.length > 0 && <p key={i}>{g.map(sentenceButton)}</p>)}
                  {before && <p className="whitespace-pre-line break-words text-muted">{before}</p>}
                  {signoff.length > 0 && <p>{signoff.map(sentenceButton)}</p>}
                  {after && <p className="whitespace-pre-line text-muted">{after}</p>}
                </>
              ) : <p className="whitespace-pre-line break-words">{draft.body}</p>}
            </div>
            {editable && (
              <ul className="mt-5 flex flex-wrap gap-4 border-t pt-3 text-sm text-muted" aria-label="Key">
                <li><span className="sourced">Underlined</span>: tied to a fact</li>
                <li><span className="unsourced">Red wavy</span>: no source or unsupported</li>
                <li>Grey: your opinion</li>
              </ul>
            )}
          </Card>

          </>}
          </div>

          {editable && (
            <Card>
              <h2 className="mb-3 text-lg font-semibold">Checks</h2>
              {lintErrors.length === 0 && lintWarnings.length === 0 && <p className="text-sm text-muted">No problems found.</p>}
              {lintErrors.length > 0 && (
                <div className="mb-3">
                  <h3 className="text-sm font-semibold text-danger">Fix before sending</h3>
                  <ul className="mt-1 list-disc pl-5 text-sm">{lintErrors.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
                </div>
              )}
              {lintWarnings.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-ink">Worth a look</h3>
                  <ul className="mt-1 list-disc pl-5 text-sm">{lintWarnings.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
                </div>
              )}
            </Card>
          )}
        </div>

        <aside className="grid content-start gap-4 lg:sticky lg:top-4 lg:self-start">
          {desktop && panel && <Card aria-label="Selected sentence"><h2 className="mb-3 text-lg font-semibold">Sentence {selected! + 1}</h2>{panel}</Card>}

          <Card>
            <h2 className="mb-2 text-lg font-semibold">Recipient</h2>
            <p className="break-all font-medium">{address ?? "No address found"}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {draft.emailClass && <Badge tone={draft.emailClass === "verified" ? "proof" : draft.emailClass === "invalid" ? "flag" : "caution"}>{EMAIL_CLASS_LABEL[draft.emailClass]}</Badge>}
              {draft.catchAll === true && <Badge tone="caution">Catch-all domain</Badge>}
            </div>
            <p className="mt-2 text-sm text-muted">{classMeaning(draft.emailClass, draft.catchAll, Boolean(address))}</p>
            <p className="mt-3 text-sm text-muted">{writerLabel(draft.provider)}</p>
          </Card>

          {editable && <NotesCard founderId={draft.founderId} facts={draft.facts} onChanged={reloadDraft} />}

          {editable && (
            <Card>
              <h2 className="mb-2 text-lg font-semibold">Send</h2>
              <p className="mb-3 text-sm text-muted">{sendExplanation(mode)}{!mode.demo && !owner && " Real sends need the owner to be signed in."}</p>
              <Button className="w-full" size="lg" disabled={busy || problems.length > 0 || draft.emailClass === "invalid" || (!mode.demo && !owner)} onClick={onSend}>
                {busy && save !== "saving" ? "Working…" : label}
              </Button>
              {problems.length > 0 && (
                <div className="mt-3 text-sm" id="send-blockers">
                  <p className="font-medium text-danger">Sending is off until these are fixed:</p>
                  <ul className="mt-1 list-disc pl-5">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
                </div>
              )}
              {draft.emailClass === "invalid" && <p className="mt-3 text-sm text-danger">This address does not work, so sending is off.</p>}
              {draft.status === "scheduled" && draft.scheduledFor ? (
                <div className="mt-3 rounded-md border p-3 text-sm">
                  <p>Scheduled for {fmtIst(draft.scheduledFor)}.</p>
                  <Button className="mt-2" size="sm" variant="secondary" disabled={busy} onClick={() => void cancelSchedule()}>Cancel schedule</Button>
                </div>
              ) : (
                <div className="mt-3">
                  <Button className="w-full" variant="secondary" disabled={busy || problems.length > 0 || draft.emailClass === "invalid" || (!mode.demo && !owner)} onClick={onSchedule}>Send at a good time</Button>
                  <p className="mt-1 text-sm text-muted">Sends on the next weekday between 09:30 and 11:00 India time. You can cancel until then.</p>
                </div>
              )}
              <Button className="mt-3 w-full" variant="secondary" disabled={busy} onClick={() => {
                if (window.confirm("Write the whole email again? Your edits will be replaced.")) { setSelected(null); void run(() => api<OutreachDraft>(`/api/outreach/${draftRef.current.id}/regenerate`, { method: "POST", body: {} })).then((d) => { if (d) setSubject(d.subject); }); }
              }}>Write the whole email again</Button>
            </Card>
          )}
        </aside>
      </div>

      {!desktop && editable && (
        <Dialog open={selected !== null && Boolean(sel)} onOpenChange={(o) => { if (!o) setSelected(null); }} title={selected !== null ? `Sentence ${selected + 1}` : "Sentence"}>
          {panel}
        </Dialog>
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
    <Card>
      <h2 className="mb-2 text-lg font-semibold">{draft.status === "sending" ? "Sending" : "Sent"}</h2>
      {draft.status === "sending" ? <Notice tone="caution">This email is being sent, or was sent and not yet saved. Do not send it again. Check Outreach in a minute.</Notice> : (
        <Notice tone={simulated ? "caution" : "proof"}>
          {simulated ? "Simulated: nothing was delivered. This is exactly what would have been sent." : "Delivered to your demo inbox. The founder did not receive it."}
          {note && ` ${note}`}
        </Notice>
      )}
      {m && (
        <dl className="mt-4 grid gap-2 text-sm">
          <div><dt className="text-muted">From</dt><dd className="break-all">{m.from}</dd></div>
          <div><dt className="text-muted">Sent to</dt><dd className="break-all">{m.to}</dd></div>
          <div><dt className="text-muted">Meant for</dt><dd className="break-all">{isNoAddress(m.intendedTo) ? NO_ADDRESS_LABEL : m.intendedTo}</dd></div>
          <div><dt className="text-muted">Subject</dt><dd>{m.subject}</dd></div>
          <div><dt className="text-muted">Message</dt><dd><pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-paper p-3 font-sans">{m.text}</pre></dd></div>
        </dl>
      )}
      <div className="mt-4 flex flex-wrap gap-3 text-sm">
        <Link href="/outreach" className="underline">Go to Outreach</Link>
        {href && <Link href={href} className="underline">Preview the proof page</Link>}
      </div>
    </Card>
  );
}
