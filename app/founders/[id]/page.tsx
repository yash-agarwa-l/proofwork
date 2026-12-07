import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Card } from "@/components/ui";
import { Breakdown, EmailBadge, ReasonList, SourceLink } from "@/app/matches/parts";
import type { FactRef } from "@/lib/contracts";
import { HttpError } from "@/lib/http";
import { STAGE_LABEL } from "@/lib/labels";
import { getFounderProfile } from "@/lib/matching/service";
import { safeUrl, xUrl } from "@/lib/matching/url";
import { requireCandidatePage } from "@/lib/session";
import { z } from "zod";
import { listContacts } from "@/lib/warmpath/service";
import { warmPaths } from "@/lib/warmpath/match";
import { IntroRequest } from "@/app/matches/intro";
import { Starters } from "./starters";
import { WriteEmail } from "./write-email";

export const metadata: Metadata = { title: "Founder" };
export const dynamic = "force-dynamic";

function FactList({ facts, shared }: { facts: FactRef[]; shared: Set<string> }) {
  return (
    <ul className="grid gap-2">
      {facts.map((f) => (
        <li key={f.id} className={shared.has(f.id) ? "rounded-md bg-verified-soft px-3 py-2" : "px-3 py-2"}>
          {shared.has(f.id) && <Badge tone="proof" className="mr-2">In common</Badge>}
          {f.text} <SourceLink url={f.sourceUrl} />
        </li>
      ))}
    </ul>
  );
}

export default async function FounderPage({ params }: { params: Promise<{ id: string }> }) {
  const candidate = await requireCandidatePage();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const p = await getFounderProfile(candidate, id).catch((e) => { if (e instanceof HttpError && e.status === 404) notFound(); throw e; });
  const path = warmPaths(await listContacts(candidate.id), { ...p.rawFounder })[0];
  const shared = new Set(p.match.reasons.filter((r) => r.signal !== "timing").flatMap((r) => r.factIds));
  const links = [
    ["LinkedIn", safeUrl(p.founder.linkedinUrl)], ["X", xUrl(p.founder.xHandle)], ["Writing", safeUrl(p.founder.publicWritingUrl)], ["Website", safeUrl(p.startup.website)],
  ].filter((l): l is [string, string] => Boolean(l[1]));
  const careers = safeUrl(p.startup.careersUrl);
  return (
    <div className="grid gap-8">
      <div>
        <Link href="/matches" className="text-sm text-muted underline underline-offset-2">Back to matches</Link>
        <h1 className="mt-2 text-3xl font-semibold">{p.founder.fullName}</h1>
        <p className="mt-1 text-muted">{[p.founder.role, p.startup.name].filter(Boolean).join(" at ")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <EmailBadge cls={p.email?.class ?? null} confidence={p.email?.confidence ?? null} />
          {links.map(([label, href]) => <a key={label} href={href} target="_blank" rel="noopener noreferrer" className="text-sm text-verified underline underline-offset-2">{label}</a>)}
        </div>
      </div>

      <Card className="grid gap-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-semibold">How you match</h2>
          <p className="text-2xl font-semibold tabular-nums">{Math.round(p.match.score)}<span className="text-sm font-normal text-muted"> / 100</span></p>
        </div>
        {p.match.reasons.length > 0 && <ReasonList reasons={p.match.reasons} refs={p.refs} />}
        {p.match.note && <p className="text-sm text-muted">{p.match.note}</p>}
        <Breakdown rows={p.match.breakdown} excludedBy={p.match.excludedBy} />
      </Card>

      {path && <IntroRequest path={path} candidateName={candidate.fullName} founderName={p.founder.fullName} startupName={p.startup.name} />}
      <WriteEmail founderId={p.founder.id} name={p.founder.fullName} />

      <Starters founderId={p.founder.id} />

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="f-h" className="grid content-start gap-3">
          <h2 id="f-h" className="font-semibold">{p.founder.fullName}</h2>
          <FactList facts={p.founderFacts} shared={shared} />
        </section>
        <section aria-labelledby="s-h" className="grid content-start gap-3">
          <h2 id="s-h" className="font-semibold">{p.startup.name}</h2>
          <p className="flex flex-wrap gap-2 px-3 text-sm">
            {p.startup.stage && <Badge>{STAGE_LABEL[p.startup.stage as keyof typeof STAGE_LABEL] ?? p.startup.stage}</Badge>}
            {p.startup.city && <Badge>{p.startup.city}</Badge>}
            {careers && <a href={careers} target="_blank" rel="noopener noreferrer" className="text-verified underline underline-offset-2">Careers{p.startup.careersLive === false ? " (page may be dead)" : ""}</a>}
          </p>
          <FactList facts={p.startupFacts} shared={shared} />
        </section>
      </div>

      {p.yourFacts.length > 0 && (
        <section aria-labelledby="y-h" className="grid gap-3">
          <h2 id="y-h" className="font-semibold">What you bring that overlaps</h2>
          <ul className="grid gap-2">
            {p.yourFacts.map((f) => <li key={f.id} className="rounded-md bg-verified-soft px-3 py-2">{f.text} <SourceLink url={f.sourceUrl} /></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
