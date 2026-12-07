import type { Metadata } from "next";
import { StartButtons } from "@/components/start-buttons";
import { EmptyState, PageHeader } from "@/components/ui";
import { getEnv } from "@/lib/env";
import { basicsOf, listFacts, listProof } from "@/lib/intake/service";
import { toFactDto, toProofDto } from "@/lib/intake/schemas";
import { Goals } from "@/lib/contracts";
import { SAMPLE_LABEL } from "@/lib/sample";
import { getCandidate } from "@/lib/session";
import { Onboarding } from "./onboarding";

export const metadata: Metadata = { title: "Your profile" };
export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const candidate = await getCandidate();
  // A new visitor has no profile at all. Nothing is filled in until they choose how to start.
  if (!candidate) {
    return (
      <>
        <PageHeader title="Your profile" description="Your facts, proof and goals go here. Nothing is filled in for you." />
        <EmptyState title="Your profile is empty" action={<StartButtons hasProfile={false} />}>Start with your own CV or the form, or look around with a sample first.</EmptyState>
      </>
    );
  }
  const [facts, proof] = await Promise.all([listFacts(candidate.id), listProof(candidate.id)]);
  return (
    <>
      <PageHeader title="Your profile" description="Add your background, check each fact, and say what you are looking for. You can use a CV, the forms, or both." />
      <Onboarding
        key={candidate.id}
        isSample={candidate.isSample}
        sampleLabel={SAMPLE_LABEL}
        sendsToGroq={getEnv().LLM_PROVIDER === "groq"}
        initialFacts={facts.map(toFactDto)}
        initialProof={proof.map((p) => toProofDto(p, p.verified ? null : "This link did not open when it was checked."))}
        initialBasics={basicsOf(candidate)}
        storyLine={candidate.storyLine ?? ""}
        voiceSample={candidate.voiceSample ?? ""}
        initialGoals={Goals.parse(candidate.goals ?? {})}
      />
    </>
  );
}
