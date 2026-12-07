import { z } from "zod";
import type { CandidateFact, ProofItem } from "@/db/schema";
import { FactKind, FactSource, Goals, ProofItemInput, ProofKind } from "@/lib/contracts";

export const FactDto = z.object({
  id: z.string(),
  kind: FactKind,
  value: z.string(),
  normalizedValue: z.string(),
  source: FactSource,
  sourceSpan: z.string().nullable(),
  confidence: z.number(),
  confirmed: z.boolean(),
});
export type FactDto = z.infer<typeof FactDto>;

export const toFactDto = (f: CandidateFact): FactDto => ({
  id: f.id, kind: f.kind, value: f.value, normalizedValue: f.normalizedValue ?? f.value, source: f.source,
  sourceSpan: f.sourceSpan, confidence: f.confidence, confirmed: f.userConfirmed,
});

export const ProofDto = z.object({
  id: z.string(),
  kind: ProofKind,
  title: z.string(),
  url: z.string(),
  summary: z.string(),
  skills: z.array(z.string()),
  metric: z.string().nullable(),
  targetRepo: z.string().nullable(),
  verified: z.boolean(),
  /** Set when the link was checked just now and did not open. */
  warning: z.string().nullable(),
});
export type ProofDto = z.infer<typeof ProofDto>;

export const toProofDto = (p: ProofItem, warning: string | null = null): ProofDto => ({
  id: p.id, kind: p.kind, title: p.title, url: p.url, summary: p.summary, skills: p.skills, metric: p.metric, targetRepo: p.targetRepo, verified: p.verified, warning,
});

const text = (max: number) => z.string().trim().min(1, "This cannot be empty.").max(max);
export const FactCreate = z.object({ kind: FactKind, value: text(200) });
export const FactPatch = z.object({ value: text(200).optional(), kind: FactKind.optional(), confirmed: z.boolean().optional() })
  .refine((v) => Object.keys(v).length > 0, "Nothing to change.");
export const FactConfirm = z.union([z.object({ all: z.literal(true) }), z.object({ ids: z.array(z.uuid()).min(1).max(200) })]);

export const BasicsInput = z.object({
  fullName: z.string().trim().min(1, "Enter your name.").max(120),
  email: z.union([z.literal(""), z.email().max(200)]).default(""),
  headline: z.string().trim().max(140).default(""),
});
export const BasicsDto = z.object({ fullName: z.string(), email: z.string(), headline: z.string() });
export type BasicsDto = z.infer<typeof BasicsDto>;

export { Goals, ProofItemInput };
// Written out so that the defaults in ProofItemInput do not overwrite fields that were not sent.
export const ProofPatch = z.object({
  kind: ProofKind.optional(),
  title: z.string().trim().min(1).max(140).optional(),
  url: z.url({ protocol: /^https?$/ }).optional(),
  summary: z.string().trim().max(280).optional(),
  skills: z.array(z.string().trim().min(1)).max(12).optional(),
  metric: z.string().trim().max(120).optional(),
  targetRepo: z.string().trim().max(140).optional(),
  recheck: z.boolean().optional(),
});

export const CvResponse = z.object({
  facts: z.array(FactDto),
  basics: BasicsDto,
  usedFallback: z.boolean(),
  added: z.number(),
  dropped: z.number(),
});
export type CvResponse = z.infer<typeof CvResponse>;
