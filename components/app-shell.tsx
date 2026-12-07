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
  return (
    <>
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:bg-highlight focus:px-4 focus:py-2">Skip to content</a>
      <header className="border-b">
        <div className="mx-auto flex max-w-[1100px] items-baseline justify-between gap-4 px-4 pt-4 sm:px-6">
          <Link href="/" className="font-display text-2xl">Proofwork</Link>
          <nav aria-label="More">
            <ul className="flex gap-4 text-sm">
              {MORE.map(([href, label]) => (
                <li key={href}><Link href={href} aria-current={under(path, href) ? "page" : undefined} className={cn("block py-2 text-muted hover:text-ink", under(path, href) && "text-ink underline decoration-2 underline-offset-4")}>{label}</Link></li>
              ))}
            </ul>
          </nav>
        </div>
        <nav aria-label="Steps" className="mx-auto max-w-[1100px] px-4 sm:px-6">
          <ol className="grid grid-cols-4">
            {STEPS.map((s, i) => {
              const active = [s.href, ...s.also].some((b) => under(path, b));
              return (
                <li key={s.href}>
                  <Link href={s.href} aria-current={active ? "step" : undefined}
                    className={cn("-mb-px flex flex-col gap-0.5 border-b-2 border-transparent py-3 text-sm text-muted hover:text-ink sm:flex-row sm:items-baseline sm:gap-2", active && "border-ink font-medium text-ink")}>
                    <span className="font-mono text-[13px]">{i + 1}</span><span>{s.label}</span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </nav>
      </header>
      <main id="content" className="mx-auto w-full max-w-[1100px] flex-1 px-4 py-8 sm:px-6 sm:py-12">{children}</main>
      <footer className="border-t">
        <div className="mx-auto flex max-w-[1100px] flex-wrap justify-between gap-x-6 gap-y-1 px-4 py-6 text-sm text-muted sm:px-6">
          <span>Proofwork is a demo and never emails real founders.</span>
          <span className="font-mono text-[13px]">{meter}</span>
        </div>
      </footer>
    </>
  );
}
