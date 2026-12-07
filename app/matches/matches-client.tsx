"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { Button, EmailClassBadge, Empty, Notice } from "@/components/ui";
import { buttonStyles } from "@/components/ui/button-styles";
import { ScoreBar } from "@/components/ui/score-bar";
import { api } from "@/lib/api";
import { DEFAULT_WEIGHTS, type Signal, type Weights } from "@/lib/contracts";
import { SIGNAL_LABEL, STAGE_LABEL } from "@/lib/labels";
import { score, SIGNALS, type ScoreCandidate, type ScoreFounder } from "@/lib/matching/score";
import type { MatchBoard } from "@/lib/matching/types";
import { warmPaths, type WarmPath } from "@/lib/warmpath/match";
import { IntroRequest } from "./intro";
import { Breakdown, quietControl, ReasonList } from "./parts";

type Props = Pick<MatchBoard, "today" | "weights" | "candidate" | "founders" | "cards" | "refs" | "feedback" | "contacts" | "candidateName">;

export function MatchesClient({ today, weights: initial, candidate, founders, cards, refs, feedback: initialFeedback, contacts, candidateName }: Props) {
  const [weights, setWeights] = useState<Weights>(initial);
  const [showCo, setShowCo] = useState(false);
  const [deadCareers, setDeadCareers] = useState(false);
  const [feedback, setFeedback] = useState(initialFeedback);
  const [fbError, setFbError] = useState<string>();
  const [introOnly, setIntroOnly] = useState(false);
  const [save, setSave] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const matches = useMemo(
    () => score(candidate as ScoreCandidate, founders as ScoreFounder[], weights, { today, excludeDeadCareers: deadCareers }),
    [candidate, founders, weights, today, deadCareers],
  );
  const paths = useMemo(() => {
    const out: Record<string, ReturnType<typeof warmPaths>> = {};
    for (const f of founders) out[f.id] = warmPaths(contacts, { ...f, role: cards[f.id]?.role });
    return out;
  }, [contacts, founders, cards]);
  const pool = matches.filter((m) => !m.excludedBy);
  const excluded = matches.filter((m) => m.excludedBy);
  const downed = pool.filter((m) => feedback[m.founderId] === "down");
  const included = pool.filter((m) => feedback[m.founderId] !== "down" && (!introOnly || (paths[m.founderId]?.length ?? 0) > 0));
  const seen = new Set<string>();
  const visible = showCo ? included : included.filter((m) => (seen.has(m.startupId) ? false : (seen.add(m.startupId), true)));
  const hidden = included.length - visible.length;

  function vote(founderId: string, v: "up" | "down") {
    const before = feedback[founderId];
    const next = before === v ? null : v;
    const apply = (x: "up" | "down" | null | undefined) => setFeedback((f) => { const c = { ...f }; if (x) c[founderId] = x; else delete c[founderId]; return c; });
    apply(next);
    setFbError(undefined);
    api("/api/matches/feedback", { method: "PUT", body: { founderId, feedback: next } }).catch(() => { apply(before); setFbError("Could not save that. Try again."); });
  }

  function change(next: Weights) {
    setWeights(next);
    setSave("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      api("/api/profile/weights", { method: "PUT", body: next }).then(() => setSave("saved"), () => setSave("error"));
    }, 600);
  }

  return (
    <div className="grid gap-2">
      <details className="border-y">
        <summary className="flex min-h-10 items-center text-sm font-medium">
          Adjust what matters <span className="ml-2 hidden font-normal text-muted sm:inline">(seven weights, the list re-ranks as you move them)</span>
        </summary>
        <div className="grid gap-4 border-t py-4">
          <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {SIGNALS.map((s: Signal) => (
              <div key={s} className="grid gap-1">
                <label htmlFor={`w-${s}`} className="flex justify-between text-sm"><span>{SIGNAL_LABEL[s]}</span><span className="font-mono text-[13px]">{Math.round(weights[s] * 100)}%</span></label>
                <input id={`w-${s}`} type="range" min={0} max={1} step={0.05} value={weights[s]} onChange={(e) => change({ ...weights, [s]: Number(e.target.value) })} className="h-6 w-full accent-ink" />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Button variant="secondary" onClick={() => change({ ...DEFAULT_WEIGHTS })}>Reset to default</Button>
            <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={deadCareers} onChange={(e) => setDeadCareers(e.target.checked)} /> Hide startups with a dead careers page</label>
            <span role="status" className={save === "error" ? "text-sm text-danger" : "text-sm text-muted"}>
              {save === "saving" ? "Saving…" : save === "saved" ? "Saved" : save === "error" ? "Could not save. Your changes still apply here." : ""}
            </span>
          </div>
          {SIGNALS.every((s) => weights[s] === 0) && <Notice tone="caution">All weights are zero, so every score is 0. The order is by email confidence, then recent news, then name.</Notice>}
        </div>
      </details>

      {founders.length === 0 ? (
        <Empty title="No startups yet" action={<Link href="/data" className={buttonStyles({ variant: "secondary" })}>See the startup list</Link>}>Founders appear here once the startup list has been loaded.</Empty>
      ) : visible.length === 0 ? (
        <Empty title="No founders match your filters" action={<Link href="/onboarding" className={buttonStyles()}>Change your goals</Link>}>
          Widen the stages or cities in your goals{excluded.length > 0 ? ", or open “Filtered out” below" : ""}.
        </Empty>
      ) : (
        <>
          <div className="grid gap-1 text-sm">
            <p className="text-muted">Each bar is one score. A segment’s width is how much that signal counts. Its fill is how well it matches.</p>
            <div className="flex flex-wrap items-center justify-between gap-x-6">
              <span aria-live="polite">{visible.length} {visible.length === 1 ? "founder" : "founders"}{hidden > 0 && !showCo ? `, ${hidden} more co-${hidden === 1 ? "founder" : "founders"} hidden` : ""}</span>
              <span className="flex flex-wrap gap-x-6">
                {contacts.length > 0 && <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={introOnly} onChange={(e) => setIntroOnly(e.target.checked)} /> With a possible intro</label>}
                <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={showCo} onChange={(e) => setShowCo(e.target.checked)} /> Show co-founders</label>
              </span>
            </div>
          </div>
          {fbError && <Notice tone="flag">{fbError}</Notice>}
          <ol className="divide-y border-y">
            {visible.map((m, i) => <li key={m.founderId}><MatchRow rank={i + 1} m={m} card={cards[m.founderId]} refs={refs} vote={feedback[m.founderId]} onVote={vote} path={paths[m.founderId]?.[0]} candidateName={candidateName} /></li>)}
          </ol>
        </>
      )}

      {downed.length > 0 && (
        <details className="border-y">
          <summary className="flex min-h-12 items-center py-2 text-sm font-medium">Hidden ({downed.length})</summary>
          <ul className="divide-y border-t">
            {downed.map((m) => (
              <li key={m.founderId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>{cards[m.founderId]?.fullName}, {cards[m.founderId]?.startupName}</span>
                <Button variant="secondary" onClick={() => vote(m.founderId, "down")}>Bring back</Button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {excluded.length > 0 && (
        <details className="border-y">
          <summary className="flex min-h-12 items-center py-2 text-sm font-medium">Filtered out ({excluded.length})</summary>
          <ul className="divide-y border-t">
            {excluded.map((m) => {
              const c = cards[m.founderId];
              return (
                <li key={m.founderId} className="grid gap-1 py-3 text-sm">
                  <span><Link href={`/founders/${m.founderId}`} className="font-medium underline underline-offset-2">{c?.fullName}</Link>, {c?.startupName}</span>
                  <span className="text-danger">{m.excludedBy}</span>
                  <Breakdown rows={m.breakdown} />
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}

function MatchRow({ rank, m, card, refs, vote, onVote, path, candidateName }: {
  rank: number; m: ReturnType<typeof score>[number]; card?: Props["cards"][string]; refs: Props["refs"];
  vote?: "up" | "down"; onVote: (id: string, v: "up" | "down") => void; path?: WarmPath; candidateName: string;
}) {
  if (!card) return null;
  const place = [card.stage ? STAGE_LABEL[card.stage] : null, card.city].filter(Boolean).join(", ");
  return (
    <div className="grid gap-x-6 gap-y-2 py-3 lg:grid-cols-[2.5rem_minmax(0,3fr)_minmax(0,5fr)_minmax(0,5fr)]">
      <p className="font-mono text-[13px] text-muted lg:pt-1.5" aria-label={`Rank ${rank}`}>{String(rank).padStart(2, "0")}</p>
      <div className="min-w-0 lg:col-start-2">
        <h2 className="text-lg font-semibold"><Link href={`/founders/${card.id}`} className="underline-offset-2 hover:underline">{card.fullName}</Link></h2>
        <p className="text-sm">{[card.role, card.startupName].filter(Boolean).join(" at ")}</p>
        {card.oneLiner && <p className="mt-1 text-sm text-muted">{card.oneLiner}</p>}
      </div>
      <div className="grid content-start gap-2 lg:col-start-3">
        <ScoreBar score={m.score} parts={m.breakdown} className="w-full" />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <EmailClassBadge value={card.emailClass} confidence={card.emailConfidence} />
          {place && <span className="text-sm text-muted">{place}</span>}
        </div>
        <div className="-ml-2 flex flex-wrap items-center gap-x-1">
        {path && <IntroRequest path={path} candidateName={candidateName} founderName={card.fullName} startupName={card.startupName} />}
        <Breakdown rows={m.breakdown} />
        <Button variant="ghost" aria-pressed={vote === "up"} onClick={() => onVote(card.id, "up")} className={`${quietControl} ${vote === "up" ? "border-ink text-ink" : ""}`}>Good fit</Button>
        <Button variant="ghost" aria-pressed={vote === "down"} onClick={() => onVote(card.id, "down")} className={quietControl}>Not for me</Button>
        </div>

      </div>
      <div className="grid content-start gap-2 lg:col-start-4">
        {m.reasons.length > 0 && <ReasonList reasons={m.reasons} refs={refs} />}
        {m.note && <p className="text-sm text-muted">{m.note}</p>}
      </div>
    </div>
  );
}

export function NoFacts() {
  return (
    <Empty title="Add your work first" action={<Link href="/onboarding" className={buttonStyles()}>Go to your profile</Link>}>
      Matches need at least one skill, college, company or community from you.
    </Empty>
  );
}
