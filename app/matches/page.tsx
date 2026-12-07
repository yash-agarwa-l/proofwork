import type { Metadata } from "next";
import Link from "next/link";
import { buttonStyles } from "@/components/ui/button-styles";
import { PageHeader } from "@/components/ui";
import { getMatchBoard } from "@/lib/matching/service";
import { requireCandidatePage } from "@/lib/session";
import { MatchesClient, NoFacts } from "./matches-client";

export const metadata: Metadata = { title: "Matches" };
export const dynamic = "force-dynamic";

export default async function MatchesPage() {
  const candidate = await requireCandidatePage();
  const board = await getMatchBoard(candidate);
  return (
    <div>
      <PageHeader title="Matches" description="Founders ranked by what you really have in common. Open any reason to see where it came from." actions={<Link href="/contacts" className={buttonStyles({ variant: "secondary" })}>Your contacts</Link>} />
      {!board.hasFacts ? <NoFacts /> : (
        <MatchesClient today={board.today} weights={board.weights} candidate={board.candidate} founders={board.founders} cards={board.cards} refs={board.refs} feedback={board.feedback} contacts={board.contacts} candidateName={board.candidateName} />
      )}
    </div>
  );
}
