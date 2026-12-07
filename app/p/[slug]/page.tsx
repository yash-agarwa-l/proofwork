import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Notice } from "@/components/ui";
import { buttonStyles } from "@/components/ui/button-styles";
import { PROOF_KIND_LABEL } from "@/lib/labels";
import { getLivePage, loadProofPage } from "@/lib/tracking/page-data";
import { SAMPLE_LABEL } from "@/lib/sample";
import { signRenderToken } from "@/lib/tracking/token";
import { logHit, visitorFrom } from "@/lib/tracking/views";
import { ProofLink, ViewTimer } from "./tracker";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ preview?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await loadProofPage((await params).slug);
  const robots = { index: false, follow: false };
  if (!data) return { title: "Page not available", robots };
  return {
    title: `${data.candidate.name}: proof for ${data.startupName}`,
    description: data.candidate.headline ?? undefined,
    robots,
  };
}

export default async function ProofPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const preview = (await searchParams).preview === "1";
  const data = await loadProofPage(slug);
  if (!data) notFound();
  if (!preview) {
    const live = await getLivePage(slug);
    if (live) await logHit(live.page.id, slug, visitorFrom(await headers())).catch(() => undefined);
  }
  const token = signRenderToken(slug);
  const { candidate, items } = data;
  const first = candidate.name.split(" ")[0] || "me";
  const hasItems = items.length > 0;
  const wrap = "[overflow-wrap:anywhere]";
  const linkBox = "[&_a]:inline-flex [&_a]:min-h-10 [&_a]:items-center";
  return (
    <article className="mx-auto max-w-[1040px] py-6 sm:py-12 lg:py-16 print:py-0">
      {(preview || candidate.isSample) && (
        <div className="mb-6 grid gap-2 print:hidden">
          {preview && <Notice tone="caution" className="py-2">Preview, not counted. Nothing you do here is logged.</Notice>}
          {candidate.isSample && <Notice className="py-2">{SAMPLE_LABEL}</Notice>}
        </div>
      )}

      <div className={hasItems ? "grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:grid-rows-[auto_1fr] lg:gap-x-16 lg:gap-y-12" : "max-w-2xl"}>
        <header className="min-w-0">
          <h1 className={`${wrap} text-5xl sm:text-6xl lg:text-7xl print:text-5xl`}>{candidate.name}</h1>
          {candidate.headline && <p className={`${wrap} mt-4 max-w-[48ch] text-lg leading-snug`}>{candidate.headline}</p>}
          <p className={`${wrap} mt-2 max-w-[48ch] text-base text-muted`}>Made for the team at {data.startupName}.</p>
          {candidate.storyLine && (
            <p className={`${wrap} mt-6 max-w-[34ch] font-display text-2xl leading-snug sm:text-3xl print:text-2xl`}>{candidate.storyLine}</p>
          )}
        </header>

        {hasItems && (
          <section aria-labelledby="proof" className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:pt-2">
            <h2 id="proof" className="sr-only">Work relevant to {data.startupName}</h2>
            <ol className="grid gap-6 2xl:grid-cols-2">
              {items.map((item, i) => {
                const lead = i === 0;
                return (
                  <li key={item.id} className={`${lead ? "p-8 2xl:col-span-2" : "p-6"} min-w-0 break-inside-avoid rounded-sm border border-ink/10 bg-card shadow-sm`}>
                    <p className="micro text-muted">{PROOF_KIND_LABEL[item.kind]}</p>
                    {item.metric && (
                      <p className={`${wrap} mt-2 font-display leading-tight ${lead ? "text-5xl sm:text-6xl" : "text-3xl sm:text-4xl"}`}>
                        <span className="sourced">{item.metric}</span>
                      </p>
                    )}
                    {lead && !item.metric ? (
                      <h3 className={`${wrap} mt-2 font-display text-3xl leading-tight sm:text-4xl`}>{item.title}</h3>
                    ) : (
                      <h3 className={`${wrap} mt-3 font-semibold leading-snug ${lead ? "text-xl" : "text-lg"}`}>{item.title}</h3>
                    )}
                    {item.summary && <p className={`${wrap} mt-2 max-w-[60ch] leading-relaxed`}>{item.summary}</p>}
                    {item.skills.length > 0 && <p className={`${wrap} mt-3 font-mono text-[13px] leading-relaxed text-muted`}>{item.skills.join(", ")}</p>}
                    {item.url && (
                      <p className={`mt-3 ${linkBox}`}>
                        <ProofLink slug={slug} token={token} itemId={item.id} href={item.url} preview={preview}>See it yourself</ProofLink>
                      </p>
                    )}
                    {item.url && <p className="mt-1 hidden break-all font-mono text-[13px] text-muted print:block">{item.url}</p>}
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {/* On wide screens this sits under the name, beside the work. On a phone it follows the work. */}
        <div className={`grid min-w-0 content-start gap-8 ${hasItems ? "" : "mt-8"}`}>
          {data.inCommon.length > 0 && (
            <section aria-labelledby="common" className="min-w-0 break-inside-avoid">
              <h2 id="common" className="font-display text-3xl">What we have in common</h2>
              <ul className="mt-4 divide-y border-y">
                {data.inCommon.map((t) => <li key={t} className={`${wrap} max-w-[60ch] py-3 leading-relaxed`}>{t}</li>)}
              </ul>
            </section>
          )}
          {data.why && (
            <section aria-labelledby="why" className="min-w-0 break-inside-avoid">
              <h2 id="why" className={`${wrap} font-display text-3xl`}>Why {data.startupName}</h2>
              <p className={`${wrap} mt-4 max-w-[60ch] leading-relaxed`}>{data.why}</p>
            </section>
          )}

      {candidate.email && (
        <section aria-labelledby="contact" className="flex flex-wrap items-center gap-x-6 gap-y-4 border-t pt-8 break-inside-avoid">
          <h2 id="contact" className="sr-only">Get in touch</h2>
          <a href={`mailto:${candidate.email}`} className={`${buttonStyles({ size: "lg" })} print:hidden`}>Email {first}</a>
          <span className="min-w-0 break-all font-mono text-[13px] text-muted print:text-ink">{candidate.email}</span>
        </section>
      )}
        </div>
      </div>
      {!preview && <ViewTimer slug={slug} token={token} />}
    </article>
  );
}
