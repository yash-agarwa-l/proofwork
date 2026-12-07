"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const STEPS = [
  { href: "/onboarding", label: "Background", also: [] },
  { href: "/matches", label: "People", also: ["/founders", "/contacts"] },
  { href: "/review", label: "Write", also: [] },
  { href: "/outreach", label: "Track", also: [] },
] as const;
const MORE = [["/data", "Startups"], ["/costs", "Costs"], ["/settings", "Settings"]] as const;
const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/** Header, numbered steps and footer. A proof page is the candidate's own, so it gets none of them. */
export function AppShell({ children, meter }: { children: ReactNode; meter: ReactNode }) {
  const path = usePathname();
  if (path.startsWith("/p/")) return <main className="mx-auto w-full max-w-[1100px] flex-1 px-4 sm:px-6">{children}</main>;
  if (path === "/") return <main className="flex-1">{children}</main>; // the landing page brings its own header and footer
  return (
    <>
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:bg-highlight focus:text-ink focus:px-4 focus:py-2">Skip to content</a>
      <header className="bg-grain overflow-hidden bg-ink text-paper [&_:focus-visible]:outline-paper">
        <div className="relative z-10 mx-auto flex max-w-[1100px] items-baseline justify-between gap-4 px-4 pt-6 pb-2 sm:px-6">
          <Link href="/" className="font-display text-2xl tracking-tight">proofwork</Link>
          <nav aria-label="More">
            <ul className="flex gap-4 text-sm">
              {MORE.map(([href, label]) => (
                <li key={href}><Link href={href} aria-current={under(path, href) ? "page" : undefined} className={cn("block py-2 text-paper/70 hover:text-paper", under(path, href) && "text-paper underline decoration-2 underline-offset-4")}>{label}</Link></li>
              ))}
            </ul>
          </nav>
        </div>
        <nav aria-label="Steps" className="relative z-10 mx-auto max-w-[1100px] px-4 sm:px-6">
          <ol className="grid grid-cols-4">
            {STEPS.map((s, i) => {
              const active = [s.href, ...s.also].some((b) => under(path, b));
              return (
                <li key={s.href}>
                  <Link href={s.href} aria-current={active ? "step" : undefined}
                    className={cn("flex flex-col gap-0.5 border-b-2 border-transparent py-4 text-sm text-paper/70 hover:text-paper sm:flex-row sm:items-baseline sm:gap-2", active && "border-highlight font-medium text-paper")}>
                    <span className="font-mono text-xs">0{i + 1}</span><span>{s.label}</span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </nav>
      </header>
      <main id="content" className="mx-auto w-full max-w-[1100px] flex-1 px-4 py-10 sm:px-6 sm:py-16">{children}</main>
      <footer className="bg-ink text-paper/70 [&_:focus-visible]:outline-paper [&_a:hover]:text-paper">
        <div className="mx-auto flex max-w-[1100px] flex-wrap justify-between gap-x-6 gap-y-1 px-4 py-8 text-sm sm:px-6">
          <span>Proofwork is a demo and never emails real founders.</span>
          <span className="font-mono text-[13px]">{meter}</span>
        </div>
      </footer>
    </>
  );
}
