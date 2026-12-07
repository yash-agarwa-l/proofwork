import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { getEnv } from "@/lib/env";
import { basicsOf, listFacts, listProof } from "@/lib/intake/service";
import { toFactDto, toProofDto } from "@/lib/intake/schemas";
import { Goals } from "@/lib/contracts";
import { requireCandidatePage } from "@/lib/session";
import { Onboarding } from "./onboarding";

export const metadata: Metadata = { title: "Your profile" };
export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const candidate = await requireCandidatePage();
  const [facts, proof] = await Promise.all([listFacts(candidate.id), listProof(candidate.id)]);
  return (
    <>
      <PageHeader title="Your profile" description="Add your background, check each fact, and say what you are looking for. You can use a CV, the forms, or both." />
      <Onboarding
        isSample={candidate.isSample}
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
