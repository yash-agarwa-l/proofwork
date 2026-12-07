import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { EmailClass, SmtpResult } from "@/lib/contracts";
import { maskAddress } from "./results";
import { describeEvidence } from "./scoring";

export interface ChosenEmail {
  address: string;
  class: z.infer<typeof EmailClass>;
  confidence: number;
  catchAll: boolean | null;
}

/** The address picked for a founder, in full. Callers mask it for anyone who is not the owner. */
export async function getChosenEmail(founderId: string): Promise<ChosenEmail | null> {
  const db = await getDb();
  const [row] = await db
    .select({ address: schema.emailCandidate.address, class: schema.emailCandidate.class, confidence: schema.emailCandidate.confidence, domain: schema.startup.domain })
    .from(schema.emailCandidate)
    .innerJoin(schema.founder, eq(schema.founder.id, schema.emailCandidate.founderId))
    .innerJoin(schema.startup, eq(schema.startup.id, schema.founder.startupId))
    .where(and(eq(schema.emailCandidate.founderId, founderId), eq(schema.emailCandidate.chosen, true)))
    .limit(1);
  if (!row) return null;
  const [profile] = await db.select({ catchAll: schema.domainProfile.catchAll }).from(schema.domainProfile).where(eq(schema.domainProfile.domain, row.domain)).limit(1);
  return { address: row.address, class: row.class, confidence: row.confidence, catchAll: profile?.catchAll ?? null };
}

export const EmailReport = z.object({
  summary: z.object({
    founders: z.number().int(),
    counts: z.object({ verified: z.number().int(), risky: z.number().int(), guess: z.number().int(), invalid: z.number().int(), none: z.number().int() }),
    domains: z.number().int(),
    catchAllPercent: z.number().nullable(),
    inconclusivePercent: z.number().nullable(),
    notTestablePercent: z.number().nullable(),
    mxMissing: z.number().int(),
  }),
  rows: z.array(z.object({
    founderId: z.string(),
    founder: z.string(),
    startup: z.string(),
    domain: z.string(),
    /** Masked unless the report was asked for with `reveal`. */
    address: z.string().nullable(),
    class: EmailClass.nullable(),
    confidence: z.number().int().nullable(),
    smtp: SmtpResult.nullable(),
    evidence: z.string(),
  })),
});
export type EmailReport = z.infer<typeof EmailReport>;

const percent = (n: number, d: number) => (d === 0 ? null : Math.round((n / d) * 100));

/** The report behind /data/emails and GET /api/emails/report. Addresses are masked here, so no caller can forget to. */
export async function getEmailReport(opts: { reveal: boolean }): Promise<EmailReport> {
  const db = await getDb();
  const [founders, candidates, domains] = await Promise.all([
    db.select({ id: schema.founder.id, name: schema.founder.fullName, startup: schema.startup.name, domain: schema.startup.domain })
      .from(schema.founder).innerJoin(schema.startup, eq(schema.startup.id, schema.founder.startupId)).orderBy(schema.startup.name, schema.founder.fullName),
    db.select().from(schema.emailCandidate),
    db.select().from(schema.domainProfile),
  ]);
  const profile = new Map(domains.map((d) => [d.domain, d]));
  const counts = { verified: 0, risky: 0, guess: 0, invalid: 0, none: 0 };
  const rows = founders.map((f) => {
    const mine = candidates.filter((c) => c.founderId === f.id);
    const best = mine.find((c) => c.chosen) ?? [...mine].sort((a, b) => b.confidence - a.confidence)[0];
    const d = profile.get(f.domain);
    if (!best) {
      counts.none++;
      return { founderId: f.id, founder: f.name, startup: f.startup, domain: f.domain, address: null, class: null, confidence: null, smtp: null, evidence: "no candidates" };
    }
    counts[best.class]++;
    const evidence = describeEvidence({
      hasMx: d?.hasMx ?? null, smtp: best.smtp, catchAll: d?.catchAll ?? null, domainTested: d?.port25Tested ?? false,
      matchesLearned: Boolean(d?.learnedPattern) && best.pattern === d?.learnedPattern, prior: 0, pattern: best.pattern,
      learnedPattern: d?.learnedPattern, patternEvidence: d?.patternEvidence, revealPattern: opts.reveal,
    });
    return {
      founderId: f.id, founder: f.name, startup: f.startup, domain: f.domain,
      address: opts.reveal ? best.address : maskAddress(best.address), class: best.class, confidence: best.confidence, smtp: best.smtp, evidence,
    };
  });
  const tested = domains.filter((d) => d.port25Tested);
  return {
    summary: {
      founders: founders.length, counts, domains: domains.length,
      catchAllPercent: percent(tested.filter((d) => d.catchAll === true).length, domains.length),
      inconclusivePercent: percent(tested.filter((d) => d.catchAll === null).length, domains.length),
      notTestablePercent: percent(domains.filter((d) => !d.port25Tested).length, domains.length),
      mxMissing: domains.filter((d) => d.hasMx === false).length,
    },
    rows,
  };
}
