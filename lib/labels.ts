import type { EmailClass, OutreachMode, OutreachStatus, ProofKind, Sector, Signal, Stage } from "./contracts";

export const STAGE_LABEL: Record<Stage, string> = { pre_seed: "Pre-seed", seed: "Seed", series_a: "Series A", series_b_plus: "Series B or later" };
export const SECTOR_LABEL: Record<Sector, string> = {
  devtools: "Developer tools", ai: "AI", fintech: "Fintech", healthtech: "Health", saas: "SaaS", consumer: "Consumer",
  logistics: "Logistics", climate: "Climate", edtech: "Education", security: "Security", data: "Data", robotics: "Robotics",
};
export const SIGNAL_LABEL: Record<Signal, string> = {
  stack: "Tech stack", alumni: "Same college", company: "Same past company", community: "Shared community",
  sector: "Sector you want", ossDependency: "You built what they use", timing: "Recent news",
};
export const EMAIL_CLASS_LABEL: Record<EmailClass, string> = { verified: "Verified", risky: "Risky", guess: "Guess", invalid: "Invalid" };
export const STATUS_LABEL: Record<OutreachStatus, string> = {
  draft: "Draft", scheduled: "Scheduled", sending: "Sending", sent: "Sent", viewed: "Viewed", replied: "Replied",
  meeting: "Meeting", no_reply: "No reply", declined: "Declined", bounced: "Bounced",
};
export const MODE_LABEL: Record<OutreachMode, string> = { advice: "Ask for advice", apply: "Apply for a role", build: "Offer to build something", referral: "Ask for a referral" };
export const PROOF_KIND_LABEL: Record<ProofKind, string> = {
  pr: "Merged PR", repo: "Repository", launch: "Launch", award: "Award", metric: "Result", talk: "Talk", writing: "Writing",
};
