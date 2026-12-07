import { getCandidate } from "@/lib/session";
import { StartButtons } from "@/components/start-buttons";

const STEPS = [
  ["Add your work", "Upload a CV or fill in a form, then check each fact."],
  ["See who fits", "Founders are ranked, and every reason points to where it came from."],
  ["Send one honest email", "A sentence without a source cannot be sent."],
] as const;

/** A letter to an invented founder, with the real facts of the person who built this. `fact` is the ledger entry beside the sentence, or null when there is none. */
const LETTER: { text: string; fact: string | null }[] = [
  { text: "We both came to open source through GSoC.", fact: "Google Summer of Code 2026, Apache Software Foundation, from the CV" },
  { text: "I built a controller that pauses data pipelines and cut job suspensions from 92 to 14 in simulation.", fact: "Solstice, from the CV, code on GitHub" },
  { text: "I study at Thapar, like you did.", fact: "Thapar Institute of Engineering and Technology, 2023 to 2027, from the CV" },
  { text: "Congratulations on your Series B.", fact: null },
];

function Letter() {
  return (
    <figure aria-labelledby="letter-note" className="rounded-lg border bg-card p-4 sm:p-8">
      <p className="mb-6">Hi Meera,</p>
      <ol className="grid gap-6 sm:gap-4">
        {LETTER.map((s) => (
          <li key={s.text} className="group grid gap-2 md:grid-cols-[minmax(0,1fr)_17rem] md:items-start md:gap-0">
            <p className="text-lg leading-relaxed sm:text-xl md:pr-6">
              <span className={s.fact ? "sourced" : "unsourced"}>{s.text}</span>
            </p>
            <p className={`relative border-l-2 py-1 pl-3 font-mono text-[13px] leading-snug md:ml-0 md:pl-4 md:before:absolute md:before:top-[15px] md:before:-left-6 md:before:h-px md:before:w-6 md:before:content-[''] ${s.fact ? "border-verified md:before:bg-verified" : "border-danger text-danger md:before:bg-danger"}`}>
              {s.fact ?? "No source, so it cannot be sent"}
            </p>
          </li>
        ))}
      </ol>
      <p className="mt-6">Yash</p>
      <figcaption id="letter-note" className="mt-6 max-w-prose border-t pt-4 text-sm text-muted">
        The work is real: it belongs to Yash Agarwal, who built this tool. Meera is an invented founder. Highlighted sentences point to a fact, and the wavy one has none.
      </figcaption>
    </figure>
  );
}

export default async function Home() {
  const candidate = await getCandidate();
  return (
    <div className="grid gap-16 py-2 sm:gap-24 sm:py-8">
      <section className="grid gap-8">
        <div className="grid max-w-3xl gap-6">
          <h1 className="text-5xl sm:text-6xl">Cold emails where every sentence has a source</h1>
          <p className="max-w-prose text-lg text-muted">Proofwork finds Indian startup founders you share something real with, and helps you write to them using only facts you can show.</p>
          <StartButtons hasProfile={Boolean(candidate)} />
        </div>
        <Letter />
      </section>

      <section aria-labelledby="how" className="grid gap-6">
        <h2 id="how" className="font-display text-3xl">How it works</h2>
        <ol className="grid divide-y border-y md:grid-cols-3 md:divide-x md:divide-y-0">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="grid content-start gap-2 py-6 md:px-6 md:first:pl-0 md:last:pr-0">
              <p className="flex items-baseline gap-3 text-lg font-medium"><span className="font-mono text-[13px] text-muted">{i + 1}</span>{title}</p>
              <p className="max-w-prose text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
