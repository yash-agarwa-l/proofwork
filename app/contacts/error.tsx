"use client";

import { ErrorState } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <ErrorState title="Contacts did not load" retry={reset}>Your saved contacts are not lost. Try again.</ErrorState>;
}
