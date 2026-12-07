import type { EmailClass, FactRef, Stage, Weights } from "@/lib/contracts";
import type { ContactView } from "@/lib/warmpath/match";
import type { ScoreCandidate, ScoredMatch, ScoreFounder } from "./score";

/** What the list shows about a founder. Never includes an address. */
export interface FounderCard {
  id: string;
  fullName: string;
  role: string | null;
  startupId: string;
  startupName: string;
  oneLiner: string | null;
  stage: Stage | null;
  city: string | null;
  emailClass: EmailClass | null;
  emailConfidence: number | null;
}

/** Everything the browser needs to score and explain, with plain serialisable values. */
export interface MatchBoard {
  today: string;
  weights: Weights;
  candidate: ScoreCandidate;
  founders: ScoreFounder[];
  cards: Record<string, FounderCard>;
  refs: Record<string, FactRef>;
  matches: ScoredMatch[];
  hasFacts: boolean;
  /** Thumbs saved per founder. */
  feedback: Record<string, "up" | "down">;
  contacts: ContactView[];
  candidateName: string;
}
