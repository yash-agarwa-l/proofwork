import { getCandidate } from "@/lib/session";
import { StartButtons } from "./start-buttons";

const STEPS = [
  ["Add your work", "Upload a CV or fill in a form, then confirm each fact."],
  ["See who fits", "Founders are ranked, and every reason links to where it came from."],
  ["Send one honest email", "A sentence without a source cannot be sent."],
] as const;

export default async function Home() {
  const candidate = await getCandidate();
  return (
    <div className="grid gap-16 py-4 sm:py-10">
      <section className="grid items-center gap-10 lg:grid-cols-2">
        <div className="grid gap-6">
          <h1 className="text-4xl leading-tight font-semibold sm:text-5xl">Cold emails where every sentence has a source</h1>
          <p className="max-w-prose text-lg text-muted">Proofwork finds Indian startup founders you have something real in common with, and helps you write to them using only facts you can show.</p>
          <StartButtons hasProfile={Boolean(candidate)} />
          <p className="text-sm text-muted">This is a demo. It never emails real founders.</p>
        </div>
        <figure className="rounded-lg border bg-card p-6 sm:p-8">
          <blockquote className="grid gap-4 leading-loose">
            <p>Hi Asha,</p>
            <p>
              <span className="sourced">We both contributed through GSoC.</span>{" "}
              <span className="sourced">I built a dashboard that shows why background jobs get stuck.</span>{" "}
              <span className="unsourced">Congratulations on your Series B.</span>
            </p>
          </blockquote>
          <figcaption className="mt-6 grid gap-1 border-t pt-4 text-sm">
            <span className="text-verified">Two sentences are tied to facts.</span>
            <span className="text-danger">One has no source, so this email cannot be sent yet.</span>
          </figcaption>
        </figure>
      </section>
      <ol className="grid gap-8 border-t pt-10 sm:grid-cols-3">
        {STEPS.map(([title, text], i) => (
          <li key={title}>
            <h2 className="font-semibold">{i + 1}. {title}</h2>
            <p className="mt-1 text-muted">{text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
