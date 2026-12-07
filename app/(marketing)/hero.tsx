import Link from "next/link";
import { StartButtons } from "@/components/start-buttons";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper";
const mark = "rounded-sm bg-highlight box-decoration-clone px-0.5";

const GRID_LABELS = [
  ["left-1/4", "[SOURCE_CHECKED]"],
  ["left-1/2", "[MATCH_RANKED]"],
  ["left-3/4", "[PROOF_LINKED]"],
] as const;

function Grid() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 hidden md:block">
      {GRID_LABELS.map(([x, label]) => (
        <div key={label}>
          <div className={`absolute inset-y-0 w-px bg-white/10 ${x}`} />
          <span className={`absolute top-2 ml-2 font-mono text-xs uppercase tracking-widest text-paper/40 ${x}`}>{label}</span>
        </div>
      ))}
      <div className="absolute inset-x-0 top-1/4 h-px bg-white/10" />
      <div className="absolute inset-x-0 top-2/3 h-px bg-white/10" />
    </div>
  );
}

export function Nav() {
  return (
    <nav aria-label="Main" className="relative flex items-center justify-between px-6 py-8">
      <Link href="/" className={`font-display text-xl ${focus}`}>proofwork</Link>
      <div className="hidden items-center gap-8 text-sm text-paper/70 md:flex">
        <a href="#how" className={`hover:text-paper ${focus}`}>How it works</a>
        <Link href="/data" className={`hover:text-paper ${focus}`}>Startups</Link>
        <Link href="/costs" className={`hover:text-paper ${focus}`}>Costs</Link>
        <a href="https://github.com/yash-agarwa-l/proofwork" className={`hover:text-paper ${focus}`}>GitHub</a>
      </div>
      <Link href="/matches" className={`inline-flex h-10 items-center rounded-full border border-paper/25 px-5 text-sm hover:border-paper ${focus}`}>Get matches</Link>
    </nav>
  );
}

function FloatCard({ children, side, tone = "" }: { children: React.ReactNode; side: "l" | "r"; tone?: string }) {
  const lineSide = side === "l" ? "left-full" : "right-full";
  const pos = side === "l" ? "right-[calc(100%+3rem)]" : "left-[calc(100%+3rem)]";
  return (
    <span aria-hidden className={`absolute top-1/2 hidden -translate-y-1/2 xl:block ${pos}`}>
      <span className={`block whitespace-nowrap rounded-sm border border-white/10 bg-ink/60 px-3 py-2 font-mono text-[11px] uppercase tracking-widest text-paper backdrop-blur ${tone}`}>{children}</span>
      <span className={`absolute top-1/2 h-px w-8 bg-white/30 ${lineSide}`} />
    </span>
  );
}

function MiniCard({ children, tone = "" }: { children: React.ReactNode; tone?: string }) {
  return <span className={`rounded-sm border border-white/10 bg-ink/60 px-3 py-2 font-mono text-[11px] uppercase tracking-widest text-paper ${tone}`}>{children}</span>;
}

function Letter() {
  return (
    <div className="mx-auto w-full max-w-[420px] xl:ml-auto xl:mr-0">
      <figure aria-labelledby="letter-note" className="relative rotate-2 rounded-sm bg-paper p-6 text-ink shadow-2xl sm:p-8">
        <div aria-hidden className="mb-6 flex gap-2"><span className="size-2.5 rounded-full bg-ink/20" /><span className="size-2.5 rounded-full bg-ink/20" /></div>
        <div className="grid gap-4 text-base leading-relaxed">
          <p>Hi Meera,</p>
          <p className="relative">
            <span className={mark}>We both came to open source through GSoC.</span>
            <FloatCard side="l">Both GSoC<br />Match reason</FloatCard>
          </p>
          <p>
            <span className={mark}>I built a controller that pauses data pipelines and cut job suspensions from 92 to 14 in simulation.</span>
          </p>
          <p className="relative">
            <span className={mark}>I study at Thapar, like you did.</span>
            <FloatCard side="l">✓ Source: CV</FloatCard>
          </p>
          <p className="relative">
            <span className="unsourced">Congratulations on your Series B.</span>
            <FloatCard side="l" tone="!text-danger-soft">! No source, can&apos;t send</FloatCard>
          </p>
          <p>Yash</p>
        </div>
      </figure>
      <div className="mt-8 flex flex-wrap gap-2 xl:hidden">
        <MiniCard>✓ Source: CV</MiniCard>
        <MiniCard>! No source, can&apos;t send</MiniCard>
      </div>
      <p id="letter-note" className="mt-6 text-sm text-paper/70">
        The work is real and belongs to Yash Agarwal, who built this. Meera is an invented founder.
      </p>
    </div>
  );
}

export function Hero({ hasProfile }: { hasProfile: boolean }) {
  return (
    <section className="bg-grain relative flex min-h-[90vh] flex-col overflow-hidden bg-ink text-paper">
      <Grid />
      <Nav />
      <div className="relative mx-auto grid w-full max-w-7xl flex-1 items-center gap-16 px-6 py-12 lg:grid-cols-2">
        <div className="grid gap-8">
          <p className="flex items-center gap-2 micro text-paper/70"><span aria-hidden className="size-2 rounded-full bg-highlight" />Cold email, with receipts</p>
          <h1 className="text-5xl leading-[1.05] md:text-6xl lg:text-7xl">Cold emails founders can check.</h1>
          <p className="max-w-md text-lg text-paper/70">Add your CV. Get ranked founders from Indian startups, with the reason each one fits you. Every claim in your email links to a fact.</p>
          <StartButtons hasProfile={hasProfile} onDark />
          <a href="#how" className={`w-fit text-sm text-paper underline underline-offset-4 ${focus}`}>See how matching works →</a>
        </div>
        <Letter />
      </div>
      <p className="relative px-6 pb-8 micro text-paper/70">Demo mode: never emails real founders.</p>
    </section>
  );
}
