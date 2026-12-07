"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Notice } from "@/components/ui";
import { buttonStyles } from "@/components/ui/button-styles";
import type { Goals } from "@/lib/contracts";
import type { BasicsDto, FactDto, ProofDto } from "@/lib/intake/schemas";
import { cn } from "@/lib/utils";
import { BasicsForm } from "./basics-form";
import { CvUpload } from "./cv-upload";
import { FactsSection } from "./facts-section";
import { GoalsForm } from "./goals-form";
import { OptionalSection } from "./optional-section";
import { ProofSection } from "./proof-section";

export function Section({ id, title, children, hint }: { id: string; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} className="grid gap-4 border-t pt-8">
      <div>
        <h2 id={`${id}-title`} className="text-xl font-semibold">{title}</h2>
        {hint && <p className="mt-1 max-w-2xl text-sm text-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export function Onboarding(props: {
  isSample: boolean; sendsToGroq: boolean; initialFacts: FactDto[]; initialProof: ProofDto[]; initialBasics: BasicsDto; initialGoals: Goals; storyLine: string; voiceSample: string;
}) {
  const [facts, setFacts] = useState(props.initialFacts);
  const [basics, setBasics] = useState(props.initialBasics);
  const [manualMessage, setManualMessage] = useState<string | null>(null);
  const factsRef = useRef<HTMLDivElement>(null);

  return (
    <div className="grid max-w-3xl gap-10">
      {props.isSample && <Notice tone="caution">This is a sample profile with invented details. Start a blank profile from the home page to use your own.</Notice>}
      {manualMessage && <Notice tone="caution">{manualMessage} Use the forms below instead.</Notice>}

      <Section id="cv" title="1. Upload your CV" hint="PDF or Word, up to 4 MB. This step is optional.">
        <CvUpload
          sendsToGroq={props.sendsToGroq}
          onDone={(r) => { setFacts(r.facts); setBasics(r.basics); setManualMessage(null); factsRef.current?.scrollIntoView({ behavior: "smooth" }); }}
          onManual={(message) => { setManualMessage(message); factsRef.current?.scrollIntoView({ behavior: "smooth" }); }}
        />
      </Section>

      <div ref={factsRef} className="scroll-mt-4">
        <Section id="facts" title="2. Your facts" hint="Only facts you confirm are used in emails. Unconfirmed facts may still help with matching.">
          <FactsSection facts={facts} setFacts={setFacts} />
        </Section>
      </div>

      <Section id="basics" title="3. Basics">
        <BasicsForm key={`${basics.fullName}|${basics.email}|${basics.headline}`} initial={basics} onSaved={setBasics} />
      </Section>

      <Section id="proof" title="4. Proof of your work" hint="Merged PRs, repos, launches, awards. Links are checked, and a link that does not open will not be picked for an email.">
        <ProofSection initial={props.initialProof} />
      </Section>

      <Section id="goals" title="5. What you want">
        <GoalsForm initial={props.initialGoals} />
      </Section>

      <OptionalSection storyLine={props.storyLine} voiceSample={props.voiceSample} />

      <div className="flex flex-wrap items-center gap-3 border-t pt-8">
        <Link href="/matches" className={cn(buttonStyles({ size: "lg" }))}>See my matches</Link>
        <p className="text-sm text-muted">You can come back and change anything later.</p>
      </div>
    </div>
  );
}
