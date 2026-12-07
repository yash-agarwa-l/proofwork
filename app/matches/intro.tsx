"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { buildIntro } from "@/lib/warmpath/intro";
import type { WarmPath } from "@/lib/warmpath/match";

function Copy({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button variant="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }, () => setDone(false))}>
      {done ? "Copied" : label}
    </Button>
  );
}

/** A possible intro through someone you know. The cold email stays available below it. */
export function IntroRequest({ path, candidateName, founderName, startupName }: { path: WarmPath; candidateName: string; founderName: string; startupName: string }) {
  const { message, blurb } = buildIntro({ candidateName, founderName, startupName, path });
  return (
    <details className="rounded-sm border border-ink/15 bg-highlight px-3 text-sm open:w-full open:py-2">
      <summary className="flex min-h-10 items-center font-medium">Ask {path.contactName} for an intro</summary>
      <p className="mt-2">{path.reason}. This is only a possible link: we do not know whether {path.contactName} knows {founderName}.</p>
      <label htmlFor={`intro-${path.contactId}-${founderName}`} className="mt-3 block font-medium">Message to {path.contactName}</label>
      <textarea id={`intro-${path.contactId}-${founderName}`} readOnly value={message} rows={9} className="mt-1 w-full rounded-sm border bg-card p-2" />
      <p className="mt-2 font-medium">One line they can forward</p>
      <p className="mt-1 rounded-sm bg-card p-2">{blurb}</p>
      <div className="mt-2 flex flex-wrap gap-2"><Copy text={message} label="Copy message" /><Copy text={blurb} label="Copy forwardable line" /></div>
    </details>
  );
}
