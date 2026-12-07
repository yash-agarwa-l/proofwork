"use client";

import { buttonStyles } from "@/components/ui/button-styles";

export default function ProofError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-xl px-1 py-24 sm:py-32">
      <h1 className="text-4xl sm:text-5xl">This page did not load</h1>
      <p className="mt-4 text-muted">Something went wrong on our side. Try again in a moment.</p>
      <button type="button" onClick={reset} className={`${buttonStyles({ variant: "secondary", size: "lg" })} mt-6`}>Try again</button>
    </div>
  );
}
