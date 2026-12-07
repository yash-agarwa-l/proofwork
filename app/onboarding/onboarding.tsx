"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, Notice } from "@/components/ui";
import { buttonStyles } from "@/components/ui/button-styles";
import { api } from "@/lib/api";
import type { Goals } from "@/lib/contracts";
import type { BasicsDto, FactDto, ProofDto } from "@/lib/intake/schemas";
import { cn } from "@/lib/utils";
import { CvUpload } from "./cv-upload";
import { FactsSection } from "./facts-section";
import { GoalsForm } from "./goals-form";
import { OptionalSection } from "./optional-section";
import { ProofSection } from "./proof-section";

const STEPS = [
  { id: "cv", label: "CV", title: "Your CV", hint: "PDF or Word, up to 4 MB. You can skip this and add facts by hand." },
  { id: "facts", label: "Facts", title: "Your facts", hint: "Only facts you confirm are used in emails. Unconfirmed facts may still help with matching." },
  { id: "proof", label: "Proof", title: "Proof of your work", hint: "Merged PRs, repos, launches, awards. Links are checked, and a link that does not open will not be picked for an email." },
  { id: "goals", label: "Goals", title: "What you want", hint: "Used to rank founders. Everything here is optional." },
] as const;
type StepId = (typeof STEPS)[number]["id"];
const isStep = (s: string | null): s is StepId => STEPS.some((x) => x.id === s);

/** The sample stays in this browser until it is replaced, so the way out is right here. */
function SampleNotice({ label }: { label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function startEmpty() {
    setBusy(true);
    setError(undefined);
    try {
      await api("/api/session", { method: "POST", body: { from: "blank" } });
      router.replace("/onboarding");
      router.refresh();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <Notice tone="caution" className="flex flex-wrap items-center justify-between gap-3">
      <span><strong className="font-medium">{label}</strong>. This is not your profile.{error && ` ${error}`}</span>
      <Button size="sm" variant="secondary" disabled={busy} onClick={startEmpty}>{busy ? "Setting up…" : "Start an empty profile"}</Button>
    </Notice>
  );
}

export function Onboarding(props: {
  isSample: boolean; sampleLabel: string; sendsToGroq: boolean; initialFacts: FactDto[]; initialProof: ProofDto[]; initialBasics: BasicsDto; initialGoals: Goals; storyLine: string; voiceSample: string;
}) {
  const [facts, setFacts] = useState(props.initialFacts);
  const [basics, setBasics] = useState(props.initialBasics);
  const [proofCount, setProofCount] = useState(props.initialProof.length);
  const [goalsSaved, setGoalsSaved] = useState(props.initialGoals.roles.length > 0);
  const [found, setFound] = useState<{ added: number; usedFallback: boolean } | null>(null);
  const [manualMessage, setManualMessage] = useState<string | null>(null);

  const param = useSearchParams().get("step");
  const step: StepId = isStep(param) ? param : props.initialFacts.length > 0 ? "facts" : "cv";
  const index = STEPS.findIndex((s) => s.id === step);

  // Move focus to the heading when the step changes, never on first load.
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    document.getElementById(`${step}-title`)?.focus();
  }, [step]);

  const go = (id: StepId) => { if (id !== step) window.history.pushState(null, "", `?step=${id}`); };

  const toCheck = facts.filter((f) => !f.confirmed).length;
  const status: Record<StepId, string> = {
    cv: facts.length > 0 || found ? "Done" : "Optional",
    facts: facts.length === 0 ? "To do" : toCheck > 0 ? `${toCheck} to check` : "Done",
    proof: proofCount > 0 ? "Done" : "To do",
    goals: goalsSaved ? "Done" : "To do",
  };
  const next = STEPS[index + 1];
  const prev = STEPS[index - 1];

  return (
    <div className="grid gap-6">
      {props.isSample && <SampleNotice label={props.sampleLabel} />}
      <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start lg:gap-12">
        <nav aria-label="Profile sections" className="lg:sticky lg:top-4">
          <ol className="grid grid-cols-4 divide-x rounded-sm border bg-card lg:grid-cols-1 lg:divide-x-0 lg:divide-y">
            {STEPS.map((s) => (
              <li key={s.id} className="min-w-0">
                <button type="button" aria-current={s.id === step ? "step" : undefined} onClick={() => go(s.id)}
                  className={cn("grid min-h-14 w-full lg:min-h-12 gap-0.5 px-2 py-2 text-left text-sm sm:px-3 lg:grid-cols-[1fr_auto] lg:items-baseline lg:gap-3",
                    s.id === step ? "bg-ink text-paper" : "hover:bg-ink/5")}>
                  <span className="font-medium">{s.label}</span>
                  <span className={cn("text-[13px] leading-tight", s.id === step ? "text-paper" : "text-muted")}>{status[s.id]}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <div className="grid min-w-0 gap-8">
          {STEPS.map((s) => (
            <section key={s.id} hidden={s.id !== step} aria-labelledby={`${s.id}-title`} className="grid max-w-3xl gap-6">
              <div>
                <h2 id={`${s.id}-title`} tabIndex={-1} className="font-display text-3xl outline-offset-4 sm:text-4xl">{s.title}</h2>
                <p className="mt-2 max-w-2xl text-muted">{s.hint}</p>
              </div>
              {s.id === "cv" && (
                <CvUpload
                  sendsToGroq={props.sendsToGroq}
                  onDone={(r) => { setFacts(r.facts); setBasics(r.basics); setManualMessage(null); setFound({ added: r.added, usedFallback: r.usedFallback }); go("facts"); }}
                  onManual={(message) => { setManualMessage(message); go("facts"); }}
                />
              )}
              {s.id === "facts" && (
                <FactsSection facts={facts} setFacts={setFacts} basics={basics} onBasicsSaved={setBasics}
                  found={found} manualMessage={manualMessage} onGoToCv={() => go("cv")} />
              )}
              {s.id === "proof" && <ProofSection initial={props.initialProof} onCount={setProofCount} />}
              {s.id === "goals" && (
                <>
                  <GoalsForm initial={props.initialGoals} onSaved={() => setGoalsSaved(true)} />
                  <OptionalSection storyLine={props.storyLine} voiceSample={props.voiceSample} />
                </>
              )}
            </section>
          ))}

          <div className="flex max-w-3xl flex-wrap items-center gap-3 border-t pt-6">
            {prev && <Button variant="secondary" onClick={() => go(prev.id)}>Back to {prev.label}</Button>}
            {next && <Button variant="secondary" onClick={() => go(next.id)}>Next: {next.label}</Button>}
            {facts.length > 0
              ? <Link href="/matches" className={cn(buttonStyles({ size: "md" }))}>See my matches</Link>
              : <p className="text-sm text-muted">Add one fact to see your matches.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
