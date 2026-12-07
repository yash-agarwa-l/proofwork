"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  ["/onboarding", "Profile"], ["/matches", "Matches"], ["/outreach", "Outreach"], ["/data", "Startups"], ["/costs", "Costs"], ["/settings", "Settings"],
] as const;

export function Nav() {
  const path = usePathname();
  if (path.startsWith("/p/")) return null;
  return (
    <nav aria-label="Main" className="border-b bg-surface">
      <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 sm:px-6">
        <Link href="/" className="py-4 font-semibold">Proofwork</Link>
        <ul className="flex gap-1 overflow-x-auto">
          {LINKS.map(([href, label]) => {
            const active = path === href || path.startsWith(`${href}/`);
            return (
              <li key={href}>
                <Link href={href} aria-current={active ? "page" : undefined} className={cn("block border-b-2 border-transparent px-3 py-4 text-sm text-muted hover:text-ink", active && "border-proof font-medium text-ink")}>{label}</Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
