import { z } from "zod";
import { EmailClass, FactRef, MatchResult, Signal, Weights } from "@/lib/contracts";

export const ScoredMatchSchema = MatchResult.extend({
  directOverlap: z.boolean(),
  note: z.string().optional(),
  breakdown: z.array(z.object({ signal: Signal, weight: z.number(), value: z.number(), points: z.number(), note: z.string() })),
});

export const MatchesResponse = z.object({
  today: z.string(),
  weights: Weights,
  hasFacts: z.boolean(),
  feedback: z.record(z.string(), z.enum(["up", "down"])),
  matches: z.array(ScoredMatchSchema),
  cards: z.record(z.string(), z.object({
    id: z.string(), fullName: z.string(), role: z.string().nullable(), startupId: z.string(), startupName: z.string(), oneLiner: z.string().nullable(),
    stage: z.string().nullable(), city: z.string().nullable(), emailClass: EmailClass.nullable(), emailConfidence: z.number().nullable(),
  })),
  refs: z.record(z.string(), FactRef),
});

const Nullable = z.string().nullable();
export const FounderResponse = z.object({
  founder: z.object({ id: z.string(), fullName: z.string(), role: Nullable, linkedinUrl: Nullable, xHandle: Nullable, publicWritingUrl: Nullable }),
  startup: z.object({
    id: z.string(), name: z.string(), website: Nullable, careersUrl: Nullable, careersLive: z.boolean().nullable(), sector: Nullable, stage: Nullable,
    city: Nullable, techTags: z.array(z.string()), oneLiner: Nullable,
  }),
  founderFacts: z.array(FactRef),
  startupFacts: z.array(FactRef),
  yourFacts: z.array(FactRef),
  email: z.object({ class: EmailClass, confidence: z.number() }).nullable(),
  refs: z.record(z.string(), FactRef),
  rawFounder: z.object({ fullName: z.string(), role: Nullable, education: z.array(z.string()), priorCompanies: z.array(z.string()), communities: z.array(z.string()), factSources: z.record(z.string(), z.string()) }),
  match: ScoredMatchSchema,
});
