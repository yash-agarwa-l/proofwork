import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Empty, PageHeader } from "@/components/ui";
import type { FactRef } from "@/lib/contracts";
import { HttpError } from "@/lib/http";
import { buildPrepBrief, type PrepBrief } from "@/lib/prep/service";
import { requireCandidatePage } from "@/lib/session";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Prep brief" };
export const dynamic = "force-dynamic";

const href = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : undefined);

function Fact({ f }: { f: FactRef }) {
  const url = href(f.sourceUrl);
  return <li>{f.text}{url && <> <a href={url} target="_blank" rel="noopener noreferrer" className="text-sm text-verified underline underline-offset-4">source</a></>}</li>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="break-inside-avoid"><h2 className="mb-2 text-lg font-semibold">{title}</h2>{children}</section>;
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
      return <Empty title="No prep brief yet">A brief is available once they have replied. <Link href="/outreach" className="underline">Back to outreach</Link></Empty>;
    }
    throw e;
  }
  return (
    <div className="mx-auto max-w-3xl">
      <style>{"@media print { nav, footer, .no-print { display: none !important; } main { padding: 0 !important; } }"}</style>
      <PageHeader title={`Prep for ${b.founderName}`} description={`A short brief for your call with ${b.startup.name}. Every line has a source.`}
        actions={<span className="no-print"><PrintButton /></span>} />
      <div className="grid gap-8">
        <Section title={b.startup.name}>
          {b.startup.summary.length === 0 ? <p className="text-muted">No sourced facts yet.</p> : <ul className="grid list-disc gap-1 pl-5">{b.startup.summary.map((f) => <Fact key={f.id} f={f} />)}</ul>}
        </Section>
        <Section title="Recent news">
          {b.startup.news.length === 0 ? <p className="text-muted">Nothing recent with a source.</p> : <ul className="grid list-disc gap-1 pl-5">{b.startup.news.map((f) => <Fact key={f.id} f={f} />)}</ul>}
        </Section>
        <Section title="Their background">
          {b.founderBackground.length === 0 ? <p className="text-muted">Nothing sourced yet.</p> : <ul className="grid list-disc gap-1 pl-5">{b.founderBackground.map((f) => <Fact key={f.id} f={f} />)}</ul>}
        </Section>
        <Section title="What you have in common">
          {b.inCommon.length === 0 ? <p className="text-muted">No overlaps found.</p> : (
            <ul className="grid list-disc gap-1 pl-5">{b.inCommon.map((r) => (
              <li key={r.text}>{r.text}{r.sources.map((s, i) => <span key={s.id}> <a href={href(s.sourceUrl)} target="_blank" rel="noopener noreferrer" className="text-sm text-verified underline underline-offset-4">source {i + 1}</a></span>)}</li>
            ))}</ul>
          )}
        </Section>
        <Section title="The proof you shared">
          {b.proofShared.length === 0 ? <p className="text-muted">No proof page was made.</p> : (
            <ul className="grid list-disc gap-1 pl-5">{b.proofShared.map((p) => <li key={p.url}>{href(p.url) ? <a href={p.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">{p.title}</a> : p.title}</li>)}</ul>
          )}
        </Section>
        <Section title="Likely questions">
          {b.questions.length === 0 ? <p className="text-muted">Add confirmed facts and proof to get questions.</p> : (
            <ol className="grid list-decimal gap-4 pl-5">{b.questions.map((q) => (
              <li key={q.question}>
                <p className="font-medium">{q.question}</p>
                <p className="mt-1 text-sm text-muted">Your facts that answer it:</p>
                <ul className="grid list-disc gap-1 pl-5 text-sm">{q.answeredBy.map((f) => <Fact key={f.id} f={f} />)}</ul>
              </li>
            ))}</ol>
          )}
        </Section>
      </div>
    </div>
  );
}
