import Link from "next/link";

const focusLight = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
const focusDark = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper";
const mark = "rounded-sm bg-highlight box-decoration-clone px-0.5";

const STEPS = [
  ["01 // Background", "Upload your CV and check the facts we pulled out."],
  ["02 // People", "Founders ranked by what you actually share."],
  ["03 // Write", "Short drafts where every claim shows its source."],
  ["04 // Track", "See who opened your proof page and who replied."],
] as const;

export function How() {
  return (
    <section id="how" aria-labelledby="how-h" className="bg-paper py-24 md:py-32">
      <h2 id="how-h" className="sr-only">How it works</h2>
      <ol className="mx-auto grid max-w-7xl gap-12 px-6 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(([label, text]) => (
          <li key={label} className="grid content-start gap-4 border-t border-ink pt-4">
            <p className="micro text-muted">{label}</p>
            <p className="text-lg">{text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const ROWS: { text: string; fact: string; label: string }[] = [
  { text: "I study at Thapar, like you did.", label: "From your CV", fact: "Thapar Institute of Engineering and Technology, Punjab, India Aug 2023 - Jun 2027" },
  { text: "I merged 8 PRs into Apache Fory.", label: "From your proof", fact: "Swift and Dart gRPC code generators in Apache Fory 1.7.0, 8 merged PRs" },
];

export function Receipts() {
  return (
    <section aria-labelledby="receipts-h" className="border-t bg-paper py-24 md:py-32">
      <div className="mx-auto max-w-7xl px-6">
        <h2 id="receipts-h" className="text-balance text-center font-display text-4xl md:text-5xl">Every sentence has a receipt.</h2>
        <div className="mt-16 grid gap-12 lg:grid-cols-2">
          <div className="rounded-sm border bg-white p-6 shadow-xl sm:p-8">
            <p className="font-mono text-sm text-muted">To: Meera (invented founder)</p>
            <p className="mt-2 border-b pb-4 font-mono text-sm text-muted">Draft</p>
            <div className="mt-6 grid gap-4 text-base leading-relaxed">
              <p>Hi Meera,</p>
              {ROWS.map((r) => <p key={r.text}><span className={mark}>{r.text}</span></p>)}
              <p><span className="unsourced">Congratulations on your Series B.</span></p>
              <p>Yash</p>
            </div>
          </div>
          <ul className="grid content-start gap-4">
            {ROWS.map((r) => (
              <li key={r.text} className="rounded-sm border border-verified/30 bg-verified-soft p-4">
                <p className="micro text-verified">✓ {r.label}</p>
                <p className="mt-2 font-mono text-[13px] leading-snug">{r.fact}</p>
              </li>
            ))}
            <li className="rounded-sm border border-danger/30 bg-danger-soft p-4">
              <p className="micro text-danger">! No source, can&apos;t send</p>
              <p className="mt-2 font-mono text-[13px] leading-snug">Nothing in the CV or the startup facts says “Series B”.</p>
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}

const PROOFS = [
  { title: "Swift and Dart gRPC code generators in Apache Fory 1.7.0", metric: "8 merged PRs", host: "gist.github.com", url: "https://gist.github.com/yash-agarwa-l/372a26d7c0bca4027716d1147aecee22" },
  { title: "Salongraphy", metric: "Used by 50+ users", host: "salongraphy.in", url: "https://salongraphy.in/" },
  { title: "Solstice", metric: "Cut job suspensions from 92 to 14 in simulated 14-day replays", host: "github.com", url: "https://github.com/Ergane-Foundation/solstice" },
];

export function Output() {
  return (
    <section aria-labelledby="out-h" className="border-t bg-card py-24 md:py-32">
      <div className="mx-auto max-w-7xl px-6">
        <p className="micro text-center text-muted">The output</p>
        <h2 id="out-h" className="mt-4 text-center font-display text-4xl md:text-5xl">Proof, not adjectives.</h2>
        <div className="mt-12 overflow-hidden rounded-xl border bg-paper shadow-xl">
          <div className="flex items-center gap-3 border-b bg-card px-4 py-3">
            <span aria-hidden className="flex gap-2"><span className="size-2.5 rounded-full bg-line" /><span className="size-2.5 rounded-full bg-line" /><span className="size-2.5 rounded-full bg-line" /></span>
            <p className="min-w-0 flex-1 truncate rounded-sm border bg-paper px-3 py-1 font-mono text-[13px] text-muted">proofwork-brown.vercel.app/p/…</p>
          </div>
          <div className="grid gap-8 p-6 sm:p-10">
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <p className="font-display text-3xl">Yash Agarwal</p>
                <span className="rounded-full border px-3 py-1 text-sm">Sample profile</span>
              </div>
              <p className="max-w-2xl text-muted">Computer science student at Thapar, GSoC 2026 contributor to the Apache Software Foundation</p>
            </div>
            <ul className="grid gap-4 md:grid-cols-3">
              {PROOFS.map((p) => (
                <li key={p.title}>
                  <a href={p.url} target="_blank" rel="noreferrer" className={`grid h-full content-start gap-3 rounded-sm border bg-card p-4 hover:border-ink ${focusLight}`}>
                    <span className="font-medium">{p.title}</span>
                    <span className={`w-fit ${mark} text-sm`}>{p.metric}</span>
                    <span className="font-mono text-[13px] text-muted">{p.host}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

const NUMBERS = ["37 Indian startups", "68 founders", "16 emails verified, 50 marked as guesses", "₹0 to run"];

export function Numbers() {
  return (
    <section aria-label="In numbers" className="border-y bg-paper">
      <ul className="mx-auto grid max-w-7xl gap-6 px-6 py-12 font-mono text-sm uppercase tracking-widest sm:grid-cols-2 lg:grid-cols-[1fr_1fr_2fr_1fr]">
        {NUMBERS.map((n) => <li key={n}>{n}</li>)}
      </ul>
    </section>
  );
}

const pill = `inline-flex h-12 items-center rounded-full border px-8 text-base ${focusDark}`;

export function FinalCta() {
  return (
    <section aria-labelledby="cta-h" className="bg-grain relative overflow-hidden bg-ink py-24 text-paper md:py-32">
      <div aria-hidden className="pointer-events-none absolute inset-0 hidden md:block">
        <div className="absolute inset-y-0 left-1/4 w-px bg-white/10" />
        <div className="absolute inset-y-0 left-3/4 w-px bg-white/10" />
      </div>
      <div className="relative mx-auto grid max-w-7xl justify-items-center gap-8 px-6 text-center">
        <h2 id="cta-h" className="font-display text-5xl md:text-6xl">Start with your CV.</h2>
        <div className="flex flex-wrap justify-center gap-4">
          <Link href="/onboarding" className={`${pill} border-paper bg-paper text-ink hover:bg-paper/85`}>Add your CV</Link>
          <Link href="/matches" className={`${pill} border-paper/25 hover:border-paper`}>Get matches</Link>
        </div>
      </div>
    </section>
  );
}

export function Footer() {
  const l = `hover:text-paper ${focusDark}`;
  return (
    <footer className="border-t border-white/10 bg-ink text-paper/70">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm">
        <p>Built for the Proofr assignment</p>
        <nav aria-label="Footer" className="flex flex-wrap gap-6">
          <a href="https://github.com/yash-agarwa-l/proofwork" className={l}>GitHub</a>
          <Link href="/data" className={l}>Startups</Link>
          <Link href="/settings" className={l}>Privacy and settings</Link>
        </nav>
      </div>
    </footer>
  );
}
