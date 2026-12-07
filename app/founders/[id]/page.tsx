import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ScoreBar } from "@/components/ui/score-bar";
import { Breakdown, EmailBadge, ReasonList } from "@/app/matches/parts";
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

function host(url?: string) {
  const href = safeUrl(url);
  if (!href) return null;
  return { href, label: new URL(href).hostname.replace(/^www\./, "") };
}

/** A ruled list in mono. A fact you share is marked with the highlighter and the words "In common". */
function FactList({ facts, shared, own }: { facts: FactRef[]; shared: Set<string>; own?: boolean }) {
  return (
    <ul className="divide-y border-y font-mono text-[13px] leading-relaxed">
      {facts.map((f) => {
        const src = host(f.sourceUrl);
        const common = own || shared.has(f.id);
        return (
          <li key={f.id} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <span className="min-w-0 break-words"><span className={common ? "sourced" : ""}>{f.text}</span>{common && <span className="ml-2 font-sans text-sm font-medium">In common</span>}</span>
            <span className="min-w-0 sm:text-right">
              {src ? <a href={src.href} target="_blank" rel="noopener noreferrer" className="break-all text-verified underline underline-offset-2">{src.label}</a> : <span className="text-muted">{f.owner === "candidate" ? "From your profile" : "No source"}</span>}
            </span>
          </li>
        );
      })}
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
    <div className="grid gap-12">
      <header className="grid gap-3">
        <Link href="/matches" className="inline-flex min-h-10 items-center text-sm text-muted underline underline-offset-2">Back to matches</Link>
        <h1 className="text-4xl sm:text-5xl">{p.founder.fullName}</h1>
        <p className="text-lg text-muted">{[p.founder.role, p.startup.name].filter(Boolean).join(" at ")}</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <EmailBadge cls={p.email?.class ?? null} confidence={p.email?.confidence ?? null} />
          {links.map(([label, href]) => <a key={label} href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center text-sm text-verified underline underline-offset-2">{label}</a>)}
        </div>
      </header>

      <section aria-labelledby="match-h" className="grid gap-4">
        <h2 id="match-h" className="text-xl font-semibold">How you match</h2>
        <ScoreBar score={p.match.score} parts={p.match.breakdown} className="max-w-xl" />
        {p.match.reasons.length > 0 && (
          <div className="grid gap-2">
            <p className="text-sm text-muted">What you have in common. Open one to see the facts and their sources.</p>
            <ReasonList reasons={p.match.reasons} refs={p.refs} />
          </div>
        )}
        {p.match.note && <p className="text-sm text-muted">{p.match.note}</p>}
        <div><Breakdown rows={p.match.breakdown} excludedBy={p.match.excludedBy} /></div>
      </section>

      <section aria-labelledby="act-h" className="grid gap-4">
        <h2 id="act-h" className="text-xl font-semibold">Reach out</h2>
        {path && <IntroRequest path={path} candidateName={candidate.fullName} founderName={p.founder.fullName} startupName={p.startup.name} />}
        <WriteEmail founderId={p.founder.id} name={p.founder.fullName} />
      </section>

      <Starters founderId={p.founder.id} />

      <section aria-labelledby="f-h" className="grid content-start gap-3">
        <h2 id="f-h" className="text-xl font-semibold">Facts about {p.founder.fullName}</h2>
        {p.founderFacts.length > 0 ? <FactList facts={p.founderFacts} shared={shared} /> : <p className="text-muted">No sourced facts yet.</p>}
      </section>

      <section aria-labelledby="s-h" className="grid content-start gap-3">
        <h2 id="s-h" className="text-xl font-semibold">Facts about {p.startup.name}</h2>
        <p className="flex flex-wrap items-center gap-x-4 text-sm text-muted">
          {p.startup.stage && <span>{STAGE_LABEL[p.startup.stage as keyof typeof STAGE_LABEL] ?? p.startup.stage}</span>}
          {p.startup.city && <span>{p.startup.city}</span>}
          {careers && <a href={careers} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center text-verified underline underline-offset-2">Careers{p.startup.careersLive === false ? " (page may be dead)" : ""}</a>}
        </p>
        {p.startupFacts.length > 0 ? <FactList facts={p.startupFacts} shared={shared} /> : <p className="text-muted">No sourced facts yet.</p>}
      </section>

      {p.yourFacts.length > 0 && (
        <section aria-labelledby="y-h" className="grid gap-3">
          <h2 id="y-h" className="text-xl font-semibold">What you bring that overlaps</h2>
          <FactList facts={p.yourFacts} shared={shared} own />
        </section>
      )}
    </div>
  );
}
