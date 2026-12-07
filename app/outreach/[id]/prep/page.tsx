import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Empty, PageHeader } from "@/components/ui";
import type { FactRef } from "@/lib/contracts";
import { HttpError } from "@/lib/http";
import { buildPrepBrief, type PrepBrief } from "@/lib/prep/service";
import { requireCandidatePage } from "@/lib/session";
import { buttonStyles } from "@/components/ui/button-styles";
import { cn } from "@/lib/utils";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Prep brief" };
export const dynamic = "force-dynamic";

const href = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : undefined);

const srcLink = "mx-0.5 inline-block min-w-6 rounded-sm border px-1 text-center font-mono text-[13px] text-verified underline underline-offset-2 hover:border-ink/60";

/** Small numbered links in one line after the fact. */
function Sources({ urls, what }: { urls: Array<string | undefined>; what: string }) {
  const links = urls.map(href).filter((u): u is string => Boolean(u));
  if (links.length === 0) return null;
  return (
    <span className="ml-1 whitespace-nowrap print:hidden">
      {links.map((u, i) => <a key={u + i} href={u} target="_blank" rel="noopener noreferrer" aria-label={`Source ${i + 1} for ${what}`} className={srcLink}>{i + 1}</a>)}
    </span>
  );
}

function Fact({ f }: { f: FactRef }) {
  const url = href(f.sourceUrl);
  return (
    <li className="py-2 font-mono text-[13px] leading-relaxed break-words">
      {f.text}<Sources urls={[f.sourceUrl]} what={f.text} />
      {url && <span className="hidden text-muted print:inline"> ({new URL(url).hostname.replace(/^www\./, "")})</span>}
    </li>
  );
}

const list = "divide-y border-y";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="break-inside-avoid"><h2 className="mb-2 font-display text-2xl">{title}</h2>{children}</section>;
}

export default async function PrepPage({ params }: { params: Promise<{ id: string }> }) {
  const candidate = await requireCandidatePage();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  let b: PrepBrief;
  try {
    b = await buildPrepBrief(candidate, id);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) notFound();
    if (e instanceof HttpError && e.status === 409) {
      return <Empty title="No prep brief yet" action={<Link href="/outreach" className={buttonStyles({ variant: "secondary" })}>Back to outreach</Link>}>A brief is available once they have replied.</Empty>;
    }
    throw e;
  }
  return (
    <div className="mx-auto max-w-3xl">
      <style>{"@media print { nav, footer, .no-print { display: none !important; } main { padding: 0 !important; } }"}</style>
      <PageHeader title={`Prep for ${b.founderName}`} description={`A short brief for your call with ${b.startup.name}. Every line has a source.`}
        actions={<span className="no-print"><PrintButton /></span>} />
      <div className="grid gap-8 print:gap-4">
        <Section title={b.startup.name}>
          {b.startup.summary.length === 0 ? <p className="text-muted">No sourced facts yet.</p> : <ul className={list}>{b.startup.summary.map((f) => <Fact key={f.id} f={f} />)}</ul>}
        </Section>
        <Section title="Recent news">
          {b.startup.news.length === 0 ? <p className="text-muted">Nothing recent with a source.</p> : <ul className={list}>{b.startup.news.map((f) => <Fact key={f.id} f={f} />)}</ul>}
        </Section>
        <Section title="Their background">
          {b.founderBackground.length === 0 ? <p className="text-muted">Nothing sourced yet.</p> : <ul className={list}>{b.founderBackground.map((f) => <Fact key={f.id} f={f} />)}</ul>}
        </Section>
        <Section title="What you have in common">
          {b.inCommon.length === 0 ? <p className="text-muted">No overlaps found.</p> : (
            <ul className={list}>{b.inCommon.map((r) => (
              <li key={r.text} className="py-2 font-mono text-[13px] leading-relaxed break-words">{r.text}<Sources urls={r.sources.map((s) => s.sourceUrl)} what={r.text} /></li>
            ))}</ul>
          )}
        </Section>
        <Section title="The proof you shared">
          {b.proofShared.length === 0 ? <p className="text-muted">No proof page was made.</p> : (
            <ul className={list}>{b.proofShared.map((p) => <li key={p.url} className="py-2">{href(p.url) ? <a href={p.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">{p.title}</a> : p.title}</li>)}</ul>
          )}
        </Section>
        <Section title="Likely questions">
          {b.questions.length === 0 ? <p className="text-muted">Add confirmed facts and proof to get questions.</p> : (
            <ol className="grid list-decimal gap-6 pl-6 marker:font-mono">{b.questions.map((q) => (
              <li key={q.question} className="break-inside-avoid pl-2">
                <p className="font-medium">{q.question}</p>
                <p className="mt-1 text-sm text-muted">Your facts that answer it</p>
                <ul className={cn(list, "mt-1")}>{q.answeredBy.map((f) => <Fact key={f.id} f={f} />)}</ul>
              </li>
            ))}</ol>
          )}
        </Section>
      </div>
    </div>
  );
}
