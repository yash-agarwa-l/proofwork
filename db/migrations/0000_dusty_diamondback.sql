CREATE TYPE "public"."channel" AS ENUM('email', 'linkedin', 'x');--> statement-breakpoint
CREATE TYPE "public"."email_class" AS ENUM('verified', 'risky', 'guess', 'invalid');--> statement-breakpoint
CREATE TYPE "public"."fact_kind" AS ENUM('education', 'company', 'skill', 'interest', 'community', 'achievement');--> statement-breakpoint
CREATE TYPE "public"."fact_source" AS ENUM('cv', 'github', 'form', 'founder_writing');--> statement-breakpoint
CREATE TYPE "public"."outreach_mode" AS ENUM('advice', 'apply', 'build', 'referral');--> statement-breakpoint
CREATE TYPE "public"."outreach_status" AS ENUM('draft', 'scheduled', 'sending', 'sent', 'viewed', 'replied', 'meeting', 'no_reply', 'declined', 'bounced');--> statement-breakpoint
CREATE TYPE "public"."proof_kind" AS ENUM('pr', 'repo', 'launch', 'award', 'metric', 'talk', 'writing');--> statement-breakpoint
CREATE TYPE "public"."reply_class" AS ENUM('positive', 'neutral', 'not_interested', 'auto_reply');--> statement-breakpoint
CREATE TYPE "public"."smtp_result" AS ENUM('accepted', 'rejected', 'unknown', 'not_tested');--> statement-breakpoint
CREATE TYPE "public"."stage" AS ENUM('pre_seed', 'seed', 'series_a', 'series_b_plus');--> statement-breakpoint
CREATE TABLE "api_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"body" jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"ts" timestamp with time zone DEFAULT now() NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text,
	"detail" jsonb
);
--> statement-breakpoint
CREATE TABLE "candidate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_hash" text,
	"is_sample" boolean DEFAULT false NOT NULL,
	"full_name" text DEFAULT '' NOT NULL,
	"email" text,
	"headline" text,
	"story_line" text,
	"raw_cv_text" text,
	"goals" jsonb,
	"voice_sample" text,
	"weights" jsonb,
	"github_username" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "candidate_session_hash_unique" UNIQUE("session_hash")
);
--> statement-breakpoint
CREATE TABLE "candidate_fact" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL,
	"kind" "fact_kind" NOT NULL,
	"value" text NOT NULL,
	"normalized_value" text,
	"source" "fact_source" NOT NULL,
	"source_span" text,
	"source_url" text,
	"confidence" real DEFAULT 1 NOT NULL,
	"user_confirmed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "candidate_fact_value_not_empty" CHECK (length(trim("candidate_fact"."value")) > 0)
);
--> statement-breakpoint
CREATE TABLE "contact" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL,
	"name" text NOT NULL,
	"college" text,
	"company" text,
	"community" text
);
--> statement-breakpoint
CREATE TABLE "domain_profile" (
	"domain" text PRIMARY KEY NOT NULL,
	"mx_hosts" text[] DEFAULT '{}' NOT NULL,
	"has_mx" boolean,
	"catch_all" boolean,
	"port25_tested" boolean DEFAULT false NOT NULL,
	"learned_pattern" text,
	"pattern_evidence" text,
	"checked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "email_candidate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"founder_id" uuid NOT NULL,
	"address" text NOT NULL,
	"pattern" text NOT NULL,
	"smtp" "smtp_result" DEFAULT 'not_tested' NOT NULL,
	"is_role" boolean DEFAULT false NOT NULL,
	"confidence" integer DEFAULT 0 NOT NULL,
	"class" "email_class" NOT NULL,
	"chosen" boolean DEFAULT false NOT NULL,
	"checked_at" timestamp with time zone,
	CONSTRAINT "email_candidate_founder_address" UNIQUE("founder_id","address")
);
--> statement-breakpoint
CREATE TABLE "founder" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"startup_id" uuid NOT NULL,
	"full_name" text NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text,
	"role" text,
	"linkedin_url" text,
	"x_handle" text,
	"education" text[] DEFAULT '{}' NOT NULL,
	"prior_companies" text[] DEFAULT '{}' NOT NULL,
	"communities" text[] DEFAULT '{}' NOT NULL,
	"bio" text,
	"public_writing_url" text,
	"source_urls" text[] NOT NULL,
	"fact_sources" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "founder_startup_name" UNIQUE("startup_id","full_name"),
	CONSTRAINT "founder_has_source" CHECK (cardinality("founder"."source_urls") > 0)
);
--> statement-breakpoint
CREATE TABLE "llm_usage" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"ts" timestamp with time zone DEFAULT now() NOT NULL,
	"candidate_id" uuid,
	"feature" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"cost_inr" numeric DEFAULT '0' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match" (
	"candidate_id" uuid NOT NULL,
	"founder_id" uuid NOT NULL,
	"score" real NOT NULL,
	"components" jsonb NOT NULL,
	"rank" integer NOT NULL,
	"feedback" text,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "match_candidate_id_founder_id_pk" PRIMARY KEY("candidate_id","founder_id")
);
--> statement-breakpoint
CREATE TABLE "outreach" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL,
	"founder_id" uuid NOT NULL,
	"channel" "channel" DEFAULT 'email' NOT NULL,
	"mode" "outreach_mode" NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"subject_options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sentences" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"ai_body_original" text,
	"edit_ratio" real,
	"lint_report" jsonb,
	"status" "outreach_status" DEFAULT 'draft' NOT NULL,
	"to_address" text,
	"scheduled_for" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"message_id" text,
	"sent_via" text,
	"sent_message" jsonb,
	"follow_up_count" integer DEFAULT 0 NOT NULL,
	"next_follow_up_at" timestamp with time zone,
	"reply_snippet" text,
	"reply_class" "reply_class",
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outreach_candidate_founder" UNIQUE("candidate_id","founder_id")
);
--> statement-breakpoint
CREATE TABLE "proof_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL,
	"kind" "proof_kind" NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"skills" text[] DEFAULT '{}' NOT NULL,
	"metric" text,
	"target_repo" text,
	"verified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "proof_page" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"outreach_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"startup_id" uuid NOT NULL,
	"proof_item_ids" uuid[] DEFAULT '{}' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked" boolean DEFAULT false NOT NULL,
	CONSTRAINT "proof_page_slug_unique" UNIQUE("slug"),
	CONSTRAINT "proof_page_outreach_id_unique" UNIQUE("outreach_id")
);
--> statement-breakpoint
CREATE TABLE "proof_view" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"proof_page_id" uuid NOT NULL,
	"ts" timestamp with time zone DEFAULT now() NOT NULL,
	"ua_hash" text NOT NULL,
	"is_bot" boolean DEFAULT false NOT NULL,
	"is_real" boolean DEFAULT false NOT NULL,
	"dwell_ms" integer,
	"clicked_proof_id" uuid
);
--> statement-breakpoint
CREATE TABLE "startup" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"domain" text NOT NULL,
	"website" text,
	"one_liner" text,
	"description" text,
	"sector" text,
	"stage" "stage",
	"city" text,
	"remote_ok" boolean,
	"team_size_band" text,
	"founded_year" integer,
	"tech_tags" text[] DEFAULT '{}' NOT NULL,
	"oss_dependencies" text[] DEFAULT '{}' NOT NULL,
	"recent_signal" text,
	"recent_signal_url" text,
	"recent_signal_date" date,
	"careers_url" text,
	"careers_live" boolean,
	"github_org" text,
	"why_i_want" text,
	"source_urls" text[] NOT NULL,
	"fact_sources" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_verified_at" timestamp with time zone,
	"embedding" jsonb,
	CONSTRAINT "startup_domain_unique" UNIQUE("domain"),
	CONSTRAINT "startup_has_source" CHECK (cardinality("startup"."source_urls") > 0)
);
--> statement-breakpoint
CREATE TABLE "suppression" (
	"value" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suppression_kind" CHECK ("suppression"."kind" in ('email','domain'))
);
--> statement-breakpoint
ALTER TABLE "candidate_fact" ADD CONSTRAINT "candidate_fact_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact" ADD CONSTRAINT "contact_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_candidate" ADD CONSTRAINT "email_candidate_founder_id_founder_id_fk" FOREIGN KEY ("founder_id") REFERENCES "public"."founder"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "founder" ADD CONSTRAINT "founder_startup_id_startup_id_fk" FOREIGN KEY ("startup_id") REFERENCES "public"."startup"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "llm_usage" ADD CONSTRAINT "llm_usage_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidate"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match" ADD CONSTRAINT "match_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match" ADD CONSTRAINT "match_founder_id_founder_id_fk" FOREIGN KEY ("founder_id") REFERENCES "public"."founder"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_founder_id_founder_id_fk" FOREIGN KEY ("founder_id") REFERENCES "public"."founder"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proof_item" ADD CONSTRAINT "proof_item_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proof_page" ADD CONSTRAINT "proof_page_outreach_id_outreach_id_fk" FOREIGN KEY ("outreach_id") REFERENCES "public"."outreach"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proof_page" ADD CONSTRAINT "proof_page_candidate_id_candidate_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proof_page" ADD CONSTRAINT "proof_page_startup_id_startup_id_fk" FOREIGN KEY ("startup_id") REFERENCES "public"."startup"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proof_view" ADD CONSTRAINT "proof_view_proof_page_id_proof_page_id_fk" FOREIGN KEY ("proof_page_id") REFERENCES "public"."proof_page"("id") ON DELETE cascade ON UPDATE no action;