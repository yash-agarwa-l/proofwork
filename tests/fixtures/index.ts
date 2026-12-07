import type { Db } from "@/db/client";
import { candidate, candidateFact, founder, proofItem, startup } from "@/db/schema";

/** Invented people and companies, for tests only. */
export const STARTUP = {
  name: "Ledgerly", domain: "ledgerly.example", website: "https://ledgerly.example", oneLiner: "Open-source ledgers for Indian lenders",
  sector: "fintech", stage: "seed" as const, city: "Bengaluru", remoteOk: true, techTags: ["Kotlin", "PostgreSQL", "React"],
  ossDependencies: ["apache/kafka"], recentSignal: "Ledgerly raised a seed round", recentSignalUrl: "https://news.example/ledgerly",
  recentSignalDate: "2026-11-20", careersUrl: "https://ledgerly.example/careers", careersLive: true, sourceUrls: ["https://ledgerly.example/about"],
  factSources: {
    one_liner: "https://ledgerly.example", sector: "https://ledgerly.example", stage: "https://news.example/ledgerly", city: "https://ledgerly.example/about",
    tech_tags: "https://github.example/ledgerly", oss_dependencies: "https://github.example/ledgerly", recent_signal: "https://news.example/ledgerly",
  },
};

export const FOUNDER = {
  fullName: "Asha Rao", firstName: "Asha", lastName: "Rao", role: "CTO", education: ["Thapar Institute of Engineering & Technology"],
  priorCompanies: ["Razorpay"], communities: ["GSoC"], sourceUrls: ["https://ledgerly.example/about"],
  factSources: {
    role: "https://ledgerly.example/about", education: "https://ledgerly.example/about", prior_companies: "https://ledgerly.example/about",
    communities: "https://summerofcode.example/asha",
  },
};

/** One candidate with facts and proof, one startup, one founder. */
export async function seedBasic(db: Db, sessionHash?: string) {
  const [c] = await db.insert(candidate).values({ fullName: "Dev Mehta", email: "dev@example.com", headline: "Backend engineer", sessionHash }).returning();
  const facts = await db.insert(candidateFact).values([
    { candidateId: c!.id, kind: "education", value: "TIET", normalizedValue: "Thapar Institute of Engineering & Technology", source: "cv", sourceSpan: "B.E., TIET", userConfirmed: true },
    { candidateId: c!.id, kind: "skill", value: "Kotlin", normalizedValue: "Kotlin", source: "cv", sourceSpan: "Kotlin, Java", userConfirmed: true },
    { candidateId: c!.id, kind: "community", value: "GSoC", normalizedValue: "GSoC", source: "form", userConfirmed: true },
    { candidateId: c!.id, kind: "company", value: "Razorpay", normalizedValue: "Razorpay", source: "cv", sourceSpan: "Intern, Razorpay", userConfirmed: false },
  ]).returning();
  const proof = await db.insert(proofItem).values([
    { candidateId: c!.id, kind: "pr", title: "Faster offset commits in Kafka", url: "https://github.example/apache/kafka/pull/1", summary: "Cut commit time by 40%", skills: ["Kotlin", "Java"], metric: "40% faster commits", targetRepo: "apache/kafka", verified: true },
  ]).returning();
  const [s] = await db.insert(startup).values(STARTUP).returning();
  const [f] = await db.insert(founder).values({ ...FOUNDER, startupId: s!.id }).returning();
  return { candidate: c!, facts, proof, startup: s!, founder: f! };
}
