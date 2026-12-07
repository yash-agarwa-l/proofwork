"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** Hidden on proof pages, which founders see. */
export function Footer({ children }: { children: ReactNode }) {
  if (usePathname().startsWith("/p/")) return null;
  return (
    <footer className="border-t">
      <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-x-6 gap-y-1 px-4 py-5 text-sm text-muted sm:px-6">
        <span>Proofwork is a demo and never emails real founders.</span>
        {children}
      </div>
    </footer>
  );
}
