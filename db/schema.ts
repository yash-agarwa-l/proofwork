import { sql } from "drizzle-orm";
import {
  bigserial, boolean, check, date, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, real, text, timestamp, unique, uuid,
} from "drizzle-orm/pg-core";
import type { Goals, LintReport, MatchReason, Sentence, SentMessage, Weights } from "@/lib/contracts";

export const factKind = pgEnum("fact_kind", ["education", "company", "skill", "interest", "community", "achievement"]);
export const factSource = pgEnum("fact_source", ["cv", "github", "form", "founder_writing"]);
export const proofKind = pgEnum("proof_kind", ["pr", "repo", "launch", "award", "metric", "talk", "writing"]);
export const stage = pgEnum("stage", ["pre_seed", "seed", "series_a", "series_b_plus"]);
export const emailClass = pgEnum("email_class", ["verified", "risky", "guess", "invalid"]);
export const smtpResult = pgEnum("smtp_result", ["accepted", "rejected", "unknown", "not_tested"]);
export const outreachStatus = pgEnum("outreach_status", [
  "draft", "scheduled", "sending", "sent", "viewed", "replied", "meeting", "no_reply", "declined", "bounced",
]);
export const outreachMode = pgEnum("outreach_mode", ["advice", "apply", "build", "referral"]);
export const channel = pgEnum("channel", ["email", "linkedin", "x"]);
export const replyClass = pgEnum("reply_class", ["positive", "neutral", "not_interested", "auto_reply"]);

const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts("created_at").notNull().defaultNow();

export const candidate = pgTable("candidate", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** SHA-256 of the visitor's cookie. The raw token is never stored. */
  sessionHash: text("session_hash").unique(),
  isSample: boolean("is_sample").notNull().default(false),
  fullName: text("full_name").notNull().default(""),
  email: text("email"),
  headline: text("headline"),
  storyLine: text("story_line"),
  rawCvText: text("raw_cv_text"),
  goals: jsonb("goals").$type<Goals>(),
  voiceSample: text("voice_sample"),
  weights: jsonb("weights").$type<Weights>(),
  githubUsername: text("github_username"),
  createdAt: createdAt(),
  updatedAt: ts("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

const candidateId = () => uuid("candidate_id").notNull().references(() => candidate.id, { onDelete: "cascade" });

export const candidateFact = pgTable("candidate_fact", {
  id: uuid("id").primaryKey().defaultRandom(),
  candidateId: candidateId(),
  kind: factKind("kind").notNull(),
  value: text("value").notNull(),
  normalizedValue: text("normalized_value"),
  source: factSource("source").notNull(),
  sourceSpan: text("source_span"),
  sourceUrl: text("source_url"),
  confidence: real("confidence").notNull().default(1),
  userConfirmed: boolean("user_confirmed").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [check("candidate_fact_value_not_empty", sql`length(trim(${t.value})) > 0`)]);

export const proofItem = pgTable("proof_item", {
  id: uuid("id").primaryKey().defaultRandom(),
  candidateId: candidateId(),
  kind: proofKind("kind").notNull(),
  title: text("title").notNull(),
  url: text("url").notNull(),
  summary: text("summary").notNull().default(""),
  skills: text("skills").array().notNull().default([]),
  metric: text("metric"),
  targetRepo: text("target_repo"),
  verified: boolean("verified").notNull().default(false),
  createdAt: createdAt(),
});

export const startup = pgTable("startup", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  domain: text("domain").notNull().unique(),
  website: text("website"),
  oneLiner: text("one_liner"),
  description: text("description"),
  sector: text("sector"),
  stage: stage("stage"),
  city: text("city"),
  remoteOk: boolean("remote_ok"),
  teamSizeBand: text("team_size_band"),
  foundedYear: integer("founded_year"),
  techTags: text("tech_tags").array().notNull().default([]),
  ossDependencies: text("oss_dependencies").array().notNull().default([]),
  recentSignal: text("recent_signal"),
  recentSignalUrl: text("recent_signal_url"),
  recentSignalDate: date("recent_signal_date"),
  careersUrl: text("careers_url"),
  careersLive: boolean("careers_live"),
  githubOrg: text("github_org"),
  whyIWant: text("why_i_want"),
  sourceUrls: text("source_urls").array().notNull(),
  /** Keys are `field` or `field.index`; values are the page the fact came from. */
  factSources: jsonb("fact_sources").$type<Record<string, string>>().notNull().default({}),
  lastVerifiedAt: ts("last_verified_at"),
  embedding: jsonb("embedding").$type<number[]>(),
}, (t) => [check("startup_has_source", sql`cardinality(${t.sourceUrls}) > 0`)]);

export const founder = pgTable("founder", {
  id: uuid("id").primaryKey().defaultRandom(),
  startupId: uuid("startup_id").notNull().references(() => startup.id, { onDelete: "cascade" }),
  fullName: text("full_name").notNull(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name"),
  role: text("role"),
  linkedinUrl: text("linkedin_url"),
  xHandle: text("x_handle"),
  education: text("education").array().notNull().default([]),
  priorCompanies: text("prior_companies").array().notNull().default([]),
  communities: text("communities").array().notNull().default([]),
  bio: text("bio"),
  publicWritingUrl: text("public_writing_url"),
  sourceUrls: text("source_urls").array().notNull(),
  factSources: jsonb("fact_sources").$type<Record<string, string>>().notNull().default({}),
}, (t) => [
  unique("founder_startup_name").on(t.startupId, t.fullName),
  check("founder_has_source", sql`cardinality(${t.sourceUrls}) > 0`),
]);

const founderId = () => uuid("founder_id").notNull().references(() => founder.id, { onDelete: "cascade" });

export const domainProfile = pgTable("domain_profile", {
  domain: text("domain").primaryKey(),
  mxHosts: text("mx_hosts").array().notNull().default([]),
  hasMx: boolean("has_mx"),
  /** null means the test was inconclusive, so nothing on this domain can be `verified`. */
  catchAll: boolean("catch_all"),
  port25Tested: boolean("port25_tested").notNull().default(false),
  learnedPattern: text("learned_pattern"),
  patternEvidence: text("pattern_evidence"),
  checkedAt: ts("checked_at"),
});

export const emailCandidate = pgTable("email_candidate", {
  id: uuid("id").primaryKey().defaultRandom(),
  founderId: founderId(),
  address: text("address").notNull(),
  pattern: text("pattern").notNull(),
  smtp: smtpResult("smtp").notNull().default("not_tested"),
  isRole: boolean("is_role").notNull().default(false),
  confidence: integer("confidence").notNull().default(0),
  class: emailClass("class").notNull(),
  chosen: boolean("chosen").notNull().default(false),
  checkedAt: ts("checked_at"),
}, (t) => [unique("email_candidate_founder_address").on(t.founderId, t.address)]);

export const match = pgTable("match", {
  candidateId: candidateId(),
  founderId: founderId(),
  score: real("score").notNull(),
  components: jsonb("components").$type<MatchReason[]>().notNull(),
  rank: integer("rank").notNull(),
  feedback: text("feedback"),
  computedAt: ts("computed_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.candidateId, t.founderId] })]);

export const outreach = pgTable("outreach", {
  id: uuid("id").primaryKey().defaultRandom(),
  candidateId: candidateId(),
  founderId: founderId(),
  channel: channel("channel").notNull().default("email"),
  mode: outreachMode("mode").notNull(),
  subject: text("subject").notNull().default(""),
  subjectOptions: jsonb("subject_options").$type<string[]>().notNull().default([]),
  sentences: jsonb("sentences").$type<Sentence[]>().notNull().default([]),
  body: text("body").notNull().default(""),
  aiBodyOriginal: text("ai_body_original"),
  editRatio: real("edit_ratio"),
  lintReport: jsonb("lint_report").$type<LintReport>(),
  /** What wrote the latest draft: "template", "groq" or "ollama". */
  provider: text("provider").notNull().default("template"),
  status: outreachStatus("status").notNull().default("draft"),
  /** The founder's address, as intended. Demo mode reroutes at send time only. */
  toAddress: text("to_address"),
  scheduledFor: ts("scheduled_for"),
  sentAt: ts("sent_at"),
  messageId: text("message_id"),
  /** "gmail" or "simulated" */
  sentVia: text("sent_via"),
  sentMessage: jsonb("sent_message").$type<SentMessage>(),
  followUpCount: integer("follow_up_count").notNull().default(0),
  nextFollowUpAt: ts("next_follow_up_at"),
  replySnippet: text("reply_snippet"),
  replyClass: replyClass("reply_class"),
  notes: text("notes"),
  createdAt: createdAt(),
}, (t) => [unique("outreach_candidate_founder").on(t.candidateId, t.founderId)]);

export const proofPage = pgTable("proof_page", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  outreachId: uuid("outreach_id").notNull().unique().references(() => outreach.id, { onDelete: "cascade" }),
  candidateId: candidateId(),
  startupId: uuid("startup_id").notNull().references(() => startup.id, { onDelete: "cascade" }),
  proofItemIds: uuid("proof_item_ids").array().notNull().default([]),
  expiresAt: ts("expires_at").notNull(),
  revoked: boolean("revoked").notNull().default(false),
});

export const proofView = pgTable("proof_view", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  proofPageId: uuid("proof_page_id").notNull().references(() => proofPage.id, { onDelete: "cascade" }),
  ts: ts("ts").notNull().defaultNow(),
  uaHash: text("ua_hash").notNull(),
  isBot: boolean("is_bot").notNull().default(false),
  isReal: boolean("is_real").notNull().default(false),
  dwellMs: integer("dwell_ms"),
  clickedProofId: uuid("clicked_proof_id"),
});

export const suppression = pgTable("suppression", {
  value: text("value").primaryKey(),
  kind: text("kind").notNull(),
  reason: text("reason"),
  createdAt: createdAt(),
}, (t) => [check("suppression_kind", sql`${t.kind} in ('email','domain')`)]);

export const contact = pgTable("contact", {
  id: uuid("id").primaryKey().defaultRandom(),
  candidateId: candidateId(),
  name: text("name").notNull(),
  college: text("college"),
  company: text("company"),
  community: text("community"),
});

/** Something the founder wrote in public, pasted by the candidate with its link. It can be cited like any other fact. */
export const founderNote = pgTable("founder_note", {
  id: uuid("id").primaryKey().defaultRandom(),
  candidateId: candidateId(),
  founderId: founderId(),
  text: text("text").notNull(),
  url: text("url").notNull(),
  createdAt: createdAt(),
});

/** A follow-up is a draft until the candidate sends it. At most two per outreach. */
export const followUp = pgTable("follow_up", {
  id: uuid("id").primaryKey().defaultRandom(),
  outreachId: uuid("outreach_id").notNull().references(() => outreach.id, { onDelete: "cascade" }),
  number: integer("number").notNull(),
  /** What is new since the last email, such as a proof item or recent news. */
  reason: text("reason").notNull(),
  sentences: jsonb("sentences").$type<Sentence[]>().notNull().default([]),
  body: text("body").notNull(),
  /** "draft", "sending" or "sent" */
  status: text("status").notNull().default("draft"),
  sentAt: ts("sent_at"),
  messageId: text("message_id"),
  sentVia: text("sent_via"),
  sentMessage: jsonb("sent_message").$type<SentMessage>(),
  createdAt: createdAt(),
}, (t) => [unique("follow_up_outreach_number").on(t.outreachId, t.number)]);

/** Small pieces of state for scheduled work, such as the time of the last mailbox check. */
export const appState = pgTable("app_state", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const llmUsage = pgTable("llm_usage", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  ts: ts("ts").notNull().defaultNow(),
  candidateId: uuid("candidate_id").references(() => candidate.id, { onDelete: "set null" }),
  feature: text("feature").notNull(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  latencyMs: integer("latency_ms").notNull().default(0),
  costInr: numeric("cost_inr").notNull().default("0"),
});

export const auditLog = pgTable("audit_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  ts: ts("ts").notNull().defaultNow(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id"),
  detail: jsonb("detail").$type<Record<string, unknown>>(),
});

export const apiCache = pgTable("api_cache", {
  key: text("key").primaryKey(),
  body: jsonb("body").notNull(),
  fetchedAt: ts("fetched_at").notNull().defaultNow(),
});

export type Candidate = typeof candidate.$inferSelect;
export type CandidateFact = typeof candidateFact.$inferSelect;
export type ProofItem = typeof proofItem.$inferSelect;
export type Startup = typeof startup.$inferSelect;
export type Founder = typeof founder.$inferSelect;
export type EmailCandidate = typeof emailCandidate.$inferSelect;
export type DomainProfile = typeof domainProfile.$inferSelect;
export type Outreach = typeof outreach.$inferSelect;
export type ProofPage = typeof proofPage.$inferSelect;
export type FounderNote = typeof founderNote.$inferSelect;
export type FollowUp = typeof followUp.$inferSelect;
export type Contact = typeof contact.$inferSelect;
