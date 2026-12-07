"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { Badge, Button, Card, Empty, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import { DEFAULT_WEIGHTS, type Signal, type Weights } from "@/lib/contracts";
import { SIGNAL_LABEL, STAGE_LABEL } from "@/lib/labels";
import { score, SIGNALS, type ScoreCandidate, type ScoreFounder } from "@/lib/matching/score";
import type { MatchBoard } from "@/lib/matching/types";
import { warmPaths, type WarmPath } from "@/lib/warmpath/match";
import { IntroRequest } from "./intro";
import { Breakdown, EmailBadge, ReasonList } from "./parts";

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
    <div className="grid gap-6">
      <details className="rounded-lg border bg-card">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
          Adjust what matters <span className="font-normal text-muted">(seven weights, the list re-ranks as you move them)</span>
        </summary>
        <div className="grid gap-4 border-t p-4">
          <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {SIGNALS.map((s: Signal) => (
              <div key={s} className="grid gap-1">
                <label htmlFor={`w-${s}`} className="flex justify-between text-sm"><span>{SIGNAL_LABEL[s]}</span><span className="tabular-nums text-muted">{Math.round(weights[s] * 100)}%</span></label>
                <input id={`w-${s}`} type="range" min={0} max={1} step={0.05} value={weights[s]} onChange={(e) => change({ ...weights, [s]: Number(e.target.value) })} className="w-full accent-verified" />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" size="sm" onClick={() => change({ ...DEFAULT_WEIGHTS })}>Reset to default</Button>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={deadCareers} onChange={(e) => setDeadCareers(e.target.checked)} /> Hide startups with a dead careers page</label>
            <span role="status" className={save === "error" ? "text-sm text-danger" : "text-sm text-muted"}>
              {save === "saving" ? "Saving…" : save === "saved" ? "Saved" : save === "error" ? "Could not save. Your changes still apply here." : ""}
            </span>
          </div>
          {SIGNALS.every((s) => weights[s] === 0) && <Notice tone="caution">All weights are zero, so every score is 0. The order is by email confidence, then recent news, then name.</Notice>}
        </div>
      </details>

      {founders.length === 0 ? (
        <Empty title="No startups yet">Founders appear here once the startup list has been loaded.</Empty>
      ) : visible.length === 0 ? (
        <Empty title="No founders match your filters">Widen the stages or cities in your goals{excluded.length > 0 ? ", or open “Filtered out” below" : ""}.</Empty>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
            <span>{visible.length} {visible.length === 1 ? "founder" : "founders"}{hidden > 0 && !showCo ? `, ${hidden} more co-${hidden === 1 ? "founder" : "founders"} hidden` : ""}</span>
            <span className="flex flex-wrap gap-4">
              {contacts.length > 0 && <label className="flex items-center gap-2"><input type="checkbox" checked={introOnly} onChange={(e) => setIntroOnly(e.target.checked)} /> With a possible intro</label>}
              <label className="flex items-center gap-2"><input type="checkbox" checked={showCo} onChange={(e) => setShowCo(e.target.checked)} /> Show co-founders</label>
            </span>
          </div>
          {fbError && <Notice tone="flag">{fbError}</Notice>}
          <ol className="grid gap-4">
            {visible.map((m, i) => <li key={m.founderId}><MatchCard rank={i + 1} m={m} card={cards[m.founderId]} refs={refs} vote={feedback[m.founderId]} onVote={vote} path={paths[m.founderId]?.[0]} candidateName={candidateName} /></li>)}
          </ol>
        </>
      )}

      {downed.length > 0 && (
        <details className="rounded-lg border bg-card">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Hidden ({downed.length})</summary>
          <ul className="grid gap-3 border-t p-4">
            {downed.map((m) => (
              <li key={m.founderId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{cards[m.founderId]?.fullName}, {cards[m.founderId]?.startupName}</span>
                <Button variant="secondary" size="sm" onClick={() => vote(m.founderId, "down")}>Bring back</Button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {excluded.length > 0 && (
        <details className="rounded-lg border bg-card">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Filtered out ({excluded.length})</summary>
          <ul className="grid gap-3 border-t p-4">
            {excluded.map((m) => {
              const c = cards[m.founderId];
              return (
                <li key={m.founderId} className="grid gap-1 text-sm">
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

function MatchCard({ rank, m, card, refs, vote, onVote, path, candidateName }: {
  rank: number; m: ReturnType<typeof score>[number]; card?: Props["cards"][string]; refs: Props["refs"];
  vote?: "up" | "down"; onVote: (id: string, v: "up" | "down") => void; path?: WarmPath; candidateName: string;
}) {
  if (!card) return null;
  return (
    <Card className="grid gap-3">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-muted">#{rank}</p>
          <h2 className="text-lg font-semibold"><Link href={`/founders/${card.id}`} className="underline-offset-2 hover:underline">{card.fullName}</Link></h2>
          <p className="text-sm">{[card.role, card.startupName].filter(Boolean).join(" at ")}</p>
          {card.oneLiner && <p className="mt-1 text-sm text-muted">{card.oneLiner}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-2xl font-semibold tabular-nums" aria-label={`Score ${Math.round(m.score)} out of 100`}>{Math.round(m.score)}</p>
          <p className="text-xs text-muted">out of 100</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {card.stage && <Badge>{STAGE_LABEL[card.stage]}</Badge>}
        {card.city && <Badge>{card.city}</Badge>}
        <EmailBadge cls={card.emailClass} confidence={card.emailConfidence} />
      </div>
      {m.reasons.length > 0 ? <ReasonList reasons={m.reasons} refs={refs} /> : null}
      {m.note && <p className="text-sm text-muted">{m.note}</p>}
      {path && <IntroRequest path={path} candidateName={candidateName} founderName={card.fullName} startupName={card.startupName} />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Breakdown rows={m.breakdown} />
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" aria-pressed={vote === "up"} onClick={() => onVote(card.id, "up")} className={vote === "up" ? "border-verified bg-verified-soft" : ""}>Good fit</Button>
          <Button variant="secondary" size="sm" aria-pressed={vote === "down"} onClick={() => onVote(card.id, "down")}>Not for me</Button>
        </div>
      </div>
    </Card>
  );
}

export function NoFacts() {
  return (
    <Empty title="Add your work first">
      Matches need at least one skill, college, company or community from you. <Link href="/onboarding" className="text-verified underline underline-offset-2">Go to your profile</Link>.
    </Empty>
  );
}
