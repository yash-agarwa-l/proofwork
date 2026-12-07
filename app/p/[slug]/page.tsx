import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Badge, Notice } from "@/components/ui";
import { PROOF_KIND_LABEL } from "@/lib/labels";
import { getLivePage, loadProofPage } from "@/lib/tracking/page-data";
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
  const { candidate } = data;
  return (
    <article className="mx-auto max-w-2xl px-1 py-6 sm:py-12">
      {preview && <Notice tone="caution" className="mb-6">Preview, not counted. Nothing you do here is logged.</Notice>}
      {candidate.isSample && <Notice className="mb-6">Sample profile. This is made-up example data.</Notice>}
      <header>
        <h1 className="text-3xl font-semibold sm:text-4xl">{candidate.name}</h1>
        {candidate.headline && <p className="mt-2 text-lg text-muted">{candidate.headline}</p>}
        {candidate.storyLine && <p className="mt-4 text-base leading-relaxed">{candidate.storyLine}</p>}
      </header>

      {data.items.length > 0 && (
        <section aria-labelledby="proof" className="mt-10">
          <h2 id="proof" className="text-lg font-semibold">Work that is relevant to {data.startupName}</h2>
          <ul className="mt-4 grid gap-4">
            {data.items.map((item) => (
              <li key={item.id} className="rounded-lg border bg-card p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="proof">{PROOF_KIND_LABEL[item.kind]}</Badge>
                  {item.metric && <span className="text-sm font-medium">{item.metric}</span>}
                </div>
                <h3 className="mt-2 text-base font-semibold">{item.title}</h3>
                {item.summary && <p className="mt-1 text-sm leading-relaxed text-muted">{item.summary}</p>}
                {item.skills.length > 0 && <p className="mt-2 text-sm text-muted">Skills: {item.skills.join(", ")}</p>}
                {item.url && <p className="mt-3 text-sm"><ProofLink slug={slug} token={token} itemId={item.id} href={item.url} preview={preview}>See it yourself</ProofLink></p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.inCommon.length > 0 && (
        <section aria-labelledby="common" className="mt-10">
          <h2 id="common" className="text-lg font-semibold">What we have in common</h2>
          <ul className="mt-3 grid list-disc gap-2 pl-5 leading-relaxed">
            {data.inCommon.map((t) => <li key={t}>{t}</li>)}
          </ul>
        </section>
      )}

      {data.why && (
        <section aria-labelledby="why" className="mt-10">
          <h2 id="why" className="text-lg font-semibold">Why {data.startupName}</h2>
          <p className="mt-3 leading-relaxed">{data.why}</p>
        </section>
      )}

      {candidate.email && (
        <section aria-labelledby="contact" className="mt-10 border-t pt-6">
          <h2 id="contact" className="text-lg font-semibold">Get in touch</h2>
          <p className="mt-3">
            <a href={`mailto:${candidate.email}`} className="inline-flex h-12 items-center rounded-md bg-verified px-5 font-medium text-white">Email {candidate.name.split(" ")[0] || "me"}</a>
          </p>
        </section>
      )}
      {!preview && <ViewTimer slug={slug} token={token} />}
    </article>
  );
}
