import type { Metadata } from "next";
import Link from "next/link";
import { buttonStyles } from "@/components/ui/button-styles";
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
      <header className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <h1 className="text-5xl sm:text-6xl">Matches</h1>
        </div>
        <Link href="/contacts" className={buttonStyles({ variant: "secondary" })}>Your contacts</Link>
      </header>
      {!board.hasFacts ? <NoFacts /> : (
        <MatchesClient today={board.today} weights={board.weights} candidate={board.candidate} founders={board.founders} cards={board.cards} refs={board.refs} feedback={board.feedback} contacts={board.contacts} candidateName={board.candidateName} />
      )}
    </div>
  );
}
