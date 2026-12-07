"use client";

import { ErrorState } from "@/components/ui";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return <ErrorState title="The drafts did not load" retry={reset}>Your drafts are saved. Try again, or reload the page.</ErrorState>;
}
