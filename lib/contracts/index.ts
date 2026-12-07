import { z } from "zod";

// Enums. These mirror the Postgres enums in db/schema.ts.
export const FactKind = z.enum(["education", "company", "skill", "interest", "community", "achievement"]);
export const FactSource = z.enum(["cv", "github", "form", "founder_writing"]);
export const ProofKind = z.enum(["pr", "repo", "launch", "award", "metric", "talk", "writing"]);
export const Stage = z.enum(["pre_seed", "seed", "series_a", "series_b_plus"]);
export const Sector = z.enum([
  "devtools", "ai", "fintech", "healthtech", "saas", "consumer", "logistics", "climate", "edtech", "security", "data", "robotics",
]);
export const EmailClass = z.enum(["verified", "risky", "guess", "invalid"]);
export const SmtpResult = z.enum(["accepted", "rejected", "unknown", "not_tested"]);
export const OutreachStatus = z.enum([
  "draft", "scheduled", "sending", "sent", "viewed", "replied", "meeting", "no_reply", "declined", "bounced",
]);
export const OutreachMode = z.enum(["advice", "apply", "build", "referral"]);
export const Signal = z.enum(["stack", "alumni", "company", "community", "sector", "ossDependency", "timing"]);

export type FactKind = z.infer<typeof FactKind>;
export type FactSource = z.infer<typeof FactSource>;
export type ProofKind = z.infer<typeof ProofKind>;
export type Stage = z.infer<typeof Stage>;
export type Sector = z.infer<typeof Sector>;
export type EmailClass = z.infer<typeof EmailClass>;
export type SmtpResult = z.infer<typeof SmtpResult>;
export type OutreachStatus = z.infer<typeof OutreachStatus>;
export type OutreachMode = z.infer<typeof OutreachMode>;
export type Signal = z.infer<typeof Signal>;

// Intake
export const ExtractedProfile = z.object({
  fullName: z.string(),
  email: z.string().optional(),
  headline: z.string().optional(),
  facts: z.array(z.object({
    kind: FactKind,
    value: z.string().trim().min(1),
    sourceSpan: z.string().max(200),
    confidence: z.number().min(0).max(1),
  })),
});
export type ExtractedProfile = z.infer<typeof ExtractedProfile>;

export const Goals = z.object({
  roles: z.array(z.string()).default([]),
  /** Empty means any stage. */
  stages: z.array(Stage).default([]),
  /** Empty means any city. */
  cities: z.array(z.string()).default([]),
  remoteOk: z.boolean().default(true),
  stipendFloorInr: z.number().int().nonnegative().optional(),
  domains: z.array(Sector).default([]),
  wantToLearn: z.string().max(500).default(""),
});
export type Goals = z.infer<typeof Goals>;

export const ProofItemInput = z.object({
  kind: ProofKind,
  title: z.string().trim().min(1).max(140),
  url: z.url({ protocol: /^https?$/ }),
  summary: z.string().trim().max(280).default(""),
  skills: z.array(z.string().trim().min(1)).max(12).default([]),
  metric: z.string().trim().max(120).optional(),
  targetRepo: z.string().trim().max(140).optional(),
});
export type ProofItemInput = z.infer<typeof ProofItemInput>;

// Facts
export const FactRef = z.object({
  id: z.string(),
  owner: z.enum(["candidate", "founder", "startup", "proof"]),
  text: z.string(),
  sourceUrl: z.string().optional(),
});
export type FactRef = z.infer<typeof FactRef>;

// Matching
export const Weights = z.record(Signal, z.number().min(0).max(1));
export type Weights = z.infer<typeof Weights>;
export const DEFAULT_WEIGHTS: Weights = {
  stack: 0.25, alumni: 0.2, company: 0.15, community: 0.15, sector: 0.1, ossDependency: 0.1, timing: 0.05,
};

export const MatchReason = z.object({
  signal: Signal,
  weight: z.number(),
  value: z.number().min(0).max(1),
  text: z.string(),
  factIds: z.array(z.string()),
});
export type MatchReason = z.infer<typeof MatchReason>;

export const MatchResult = z.object({
  founderId: z.string(),
  startupId: z.string(),
  /** 0 to 100 */
  score: z.number(),
  rank: z.number().int(),
  reasons: z.array(MatchReason),
  excludedBy: z.string().optional(),
});
export type MatchResult = z.infer<typeof MatchResult>;

// Compose
export const SentenceKind = z.enum(["body", "greeting", "ask", "signoff", "opinion"]);
export type SentenceKind = z.infer<typeof SentenceKind>;
export const Sentence = z.object({ text: z.string().trim().min(1), kind: SentenceKind, factIds: z.array(z.string()) });
export type Sentence = z.infer<typeof Sentence>;

export const ComposeInput = z.object({
  mode: OutreachMode,
  candidateFacts: z.array(FactRef),
  founderFacts: z.array(FactRef),
  proof: z.array(FactRef),
  reasons: z.array(MatchReason),
  voiceSample: z.string().optional(),
});
export type ComposeInput = z.infer<typeof ComposeInput>;

export const ComposedEmail = z.object({
  subjectOptions: z.tuple([z.string(), z.string(), z.string()]),
  sentences: z.array(Sentence).min(3),
  ask: z.string(),
});
export type ComposedEmail = z.infer<typeof ComposedEmail>;

/** Only sentences with a problem are listed. */
export const GroundingReport = z.array(z.object({
  sentenceIndex: z.number().int(),
  unknownEntities: z.array(z.string()),
  unknownNumbers: z.array(z.string()),
  /** A sentence that needs a source and has none. */
  unsourced: z.boolean(),
}));
export type GroundingReport = z.infer<typeof GroundingReport>;

const LintIssue = z.object({ rule: z.string(), message: z.string() });
export const LintReport = z.object({ errors: z.array(LintIssue), warnings: z.array(LintIssue) });
export type LintReport = z.infer<typeof LintReport>;

export const SentMessage = z.object({
  from: z.string(), to: z.string(), intendedTo: z.string(), subject: z.string(), text: z.string(),
});
export type SentMessage = z.infer<typeof SentMessage>;

/** What POST /api/outreach/compose, GET and PATCH /api/outreach/:id return. */
export const OutreachDraft = z.object({
  id: z.string(),
  founderId: z.string(),
  founderName: z.string(),
  startupName: z.string(),
  mode: OutreachMode,
  status: OutreachStatus,
  subject: z.string(),
  subjectOptions: z.array(z.string()),
  sentences: z.array(Sentence),
  body: z.string(),
  /** Every fact the draft may cite, so the UI can show and re-tag sources. */
  facts: z.array(FactRef),
  grounding: GroundingReport,
  lint: LintReport,
  proofSlug: z.string().nullable(),
  /** ISO time, when the email is scheduled. */
  scheduledFor: z.string().nullable(),
  /** Masked unless the owner is signed in. */
  toAddress: z.string().nullable(),
  emailClass: EmailClass.nullable(),
  catchAll: z.boolean().nullable(),
  provider: z.string(),
  sentVia: z.string().nullable(),
  sentMessage: SentMessage.nullable(),
});
export type OutreachDraft = z.infer<typeof OutreachDraft>;

export const ApiError = z.object({ error: z.string(), code: z.string().optional() });
export type ApiError = z.infer<typeof ApiError>;
