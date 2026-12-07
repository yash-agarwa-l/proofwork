"use client";

import { useEffect, type ReactNode } from "react";

const MIN_VISIBLE_MS = 4000;

function send(body: Record<string, unknown>) {
  void fetch("/api/proof/view", {
    method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }).catch(() => undefined);
}

/** Sends one view after the page has been visible for 4 s in total. The timer stops while the tab is hidden. */
export function ViewTimer({ slug, token }: { slug: string; token: string }) {
  useEffect(() => {
    let visible = 0;
    let since: number | null = document.visibilityState === "visible" ? Date.now() : null;
    let done = false;
    const total = () => visible + (since === null ? 0 : Date.now() - since);
    const onChange = () => {
      if (document.visibilityState === "hidden" && since !== null) { visible += Date.now() - since; since = null; }
      else if (document.visibilityState === "visible" && since === null) since = Date.now();
    };
    const tick = window.setInterval(() => {
      if (done || total() < MIN_VISIBLE_MS) return;
      done = true;
      window.clearInterval(tick);
      send({ slug, token, dwellMs: Math.round(total()) });
    }, 250);
    document.addEventListener("visibilitychange", onChange);
    return () => { window.clearInterval(tick); document.removeEventListener("visibilitychange", onChange); };
  }, [slug, token]);
  return null;
}

/** An external link that reports the click. In preview there is nothing to report. */
export function ProofLink({ slug, token, itemId, href, preview, children }: { slug: string; token: string; itemId: string; href: string; preview: boolean; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-verified underline underline-offset-4"
      onClick={() => { if (!preview) send({ slug, token, clickedProofId: itemId }); }}>
      {children}
    </a>
  );
}
