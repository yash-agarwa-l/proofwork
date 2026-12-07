import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { Sector, Stage } from "@/lib/contracts";

export const STALE_DAYS = 30;

/** Not verified in the last 30 days, or never. */
export function isStale(lastVerifiedAt: Date | null, now = new Date()): boolean {
  return !lastVerifiedAt || now.getTime() - lastVerifiedAt.getTime() > STALE_DAYS * 86_400_000;
}

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
export const StartupFilters = z.object({
  sector: z.preprocess(emptyToUndefined, Sector.optional()),
  stage: z.preprocess(emptyToUndefined, Stage.optional()),
  city: z.preprocess(emptyToUndefined, z.string().trim().max(80).optional()),
});
export type StartupFilters = z.infer<typeof StartupFilters>;

export const StartupItem = z.object({
  id: z.string(),
  name: z.string(),
  domain: z.string(),
  website: z.string().nullable(),
  oneLiner: z.string().nullable(),
  sector: z.string().nullable(),
  stage: Stage.nullable(),
  city: z.string().nullable(),
  sourceUrls: z.array(z.string()),
  lastVerifiedAt: z.string().nullable(),
  stale: z.boolean(),
  founders: z.array(z.object({ id: z.string(), fullName: z.string(), role: z.string().nullable(), sourceUrls: z.array(z.string()) })),
});
export type StartupItem = z.infer<typeof StartupItem>;

export const StartupList = z.object({
  startups: z.array(StartupItem),
  options: z.object({ sectors: z.array(z.string()), stages: z.array(Stage), cities: z.array(z.string()) }),
});
export type StartupList = z.infer<typeof StartupList>;

/** Public data only: no addresses. */
export async function listStartups(filters: StartupFilters, now = new Date()): Promise<StartupList> {
  const db = await getDb();
  const where = and(
    filters.sector ? eq(schema.startup.sector, filters.sector) : undefined,
    filters.stage ? eq(schema.startup.stage, filters.stage) : undefined,
    filters.city ? sql`lower(${schema.startup.city}) = ${filters.city.toLowerCase()}` : undefined,
  );
  const rows = await db.select().from(schema.startup).where(where).orderBy(asc(schema.startup.name));
  const founders = rows.length === 0 ? [] : await db.select().from(schema.founder).where(inArray(schema.founder.startupId, rows.map((r) => r.id))).orderBy(asc(schema.founder.fullName));
  const facets = await db.select({ sector: schema.startup.sector, stage: schema.startup.stage, city: schema.startup.city }).from(schema.startup);
  const uniq = <T>(xs: (T | null)[]) => [...new Set(xs.filter((x): x is T => Boolean(x)))].sort();
  return {
    startups: rows.map((s) => ({
      id: s.id, name: s.name, domain: s.domain, website: s.website, oneLiner: s.oneLiner, sector: s.sector, stage: s.stage, city: s.city,
      sourceUrls: s.sourceUrls, lastVerifiedAt: s.lastVerifiedAt?.toISOString() ?? null, stale: isStale(s.lastVerifiedAt, now),
      founders: founders.filter((f) => f.startupId === s.id).map((f) => ({ id: f.id, fullName: f.fullName, role: f.role, sourceUrls: f.sourceUrls })),
    })),
    options: { sectors: uniq(facets.map((f) => f.sector)), stages: uniq(facets.map((f) => f.stage)), cities: uniq(facets.map((f) => f.city)) },
  };
}
