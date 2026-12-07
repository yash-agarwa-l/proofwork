import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Button, Card, Empty, Field, PageHeader, Select } from "@/components/ui";
import { SECTOR_LABEL, STAGE_LABEL } from "@/lib/labels";
import type { Sector } from "@/lib/contracts";
import { listStartups, StartupFilters } from "./queries";

export const metadata: Metadata = { title: "Startups" };
export const dynamic = "force-dynamic";

const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };

function Sources({ urls, label }: { urls: string[]; label: string }) {
  return (
    <ul aria-label={label} className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
      {urls.map((u) => (
        <li key={u}><a href={u} target="_blank" rel="noopener noreferrer" className="text-verified underline underline-offset-2">{host(u)}</a></li>
      ))}
    </ul>
  );
}

export default async function DataPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const first = (k: string) => { const v = raw[k]; return Array.isArray(v) ? v[0] : v; };
  // A filter value that is not valid is ignored, not an error.
  const parsed = StartupFilters.safeParse({ sector: first("sector"), stage: first("stage"), city: first("city") });
  const filters = parsed.success ? parsed.data : {};
  const { startups, options } = await listStartups(filters);
  const filtered = Boolean(filters.sector || filters.stage || filters.city);

  return (
    <div>
      <PageHeader title="Startups" description="Every fact on this page links to the page it came from. Rows not checked in 30 days are marked stale." />
      <form method="get" className="mb-8 grid gap-4 rounded-sm border border-ink/10 bg-card p-4 sm:grid-cols-[repeat(3,1fr)_auto] sm:items-end">
        <Field id="sector" label="Sector">
          <Select id="sector" name="sector" defaultValue={filters.sector ?? ""}>
            <option value="">All sectors</option>
            {options.sectors.map((s) => <option key={s} value={s}>{SECTOR_LABEL[s as Sector] ?? s}</option>)}
          </Select>
        </Field>
        <Field id="stage" label="Stage">
          <Select id="stage" name="stage" defaultValue={filters.stage ?? ""}>
            <option value="">All stages</option>
            {options.stages.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
          </Select>
        </Field>
        <Field id="city" label="City">
          <Select id="city" name="city" defaultValue={filters.city ?? ""}>
            <option value="">All cities</option>
            {options.cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <div className="flex gap-2">
          <Button type="submit">Filter</Button>
          {filtered && <Link href="/data" className="inline-flex h-10 items-center px-3 text-sm underline">Clear</Link>}
        </div>
      </form>

      <p className="mb-4 text-sm text-muted" aria-live="polite">{startups.length} {startups.length === 1 ? "startup" : "startups"}</p>
      {startups.length === 0 ? (
        <Empty title={filtered ? "No startups match these filters" : "No startups yet"}>
          {filtered ? "Try a different sector, stage or city." : "Run the seed script to load them."}
        </Empty>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {startups.map((s) => (
            <li key={s.id}>
              <Card className="grid h-full content-start gap-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="text-lg font-semibold">{s.website ? <a href={s.website} target="_blank" rel="noopener noreferrer" className="hover:underline">{s.name}</a> : s.name}</h2>
                  {s.stale && <Badge tone="caution">Stale: not verified in 30 days</Badge>}
                </div>
                {s.oneLiner && <p>{s.oneLiner}</p>}
                <div className="flex flex-wrap gap-2">
                  {s.sector && <Badge>{SECTOR_LABEL[s.sector as Sector] ?? s.sector}</Badge>}
                  {s.stage && <Badge>{STAGE_LABEL[s.stage]}</Badge>}
                  {s.city && <Badge>{s.city}</Badge>}
                </div>
                <div className="grid gap-1">
                  <span className="text-sm font-medium">Sources</span>
                  <Sources urls={s.sourceUrls} label={`Sources for ${s.name}`} />
                </div>
                {s.founders.length > 0 && (
                  <div className="grid gap-2 border-t pt-3">
                    <span className="text-sm font-medium">Founders</span>
                    <ul className="grid gap-2">
                      {s.founders.map((f) => (
                        <li key={f.id} className="grid gap-1">
                          <span>{f.fullName}{f.role && <span className="text-muted">, {f.role}</span>}</span>
                          <Sources urls={f.sourceUrls} label={`Sources for ${f.fullName}`} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
