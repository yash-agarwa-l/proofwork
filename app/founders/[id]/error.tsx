"use client";

import { ErrorState } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <ErrorState title="This founder did not load" retry={reset}>Nothing was sent. Try again, or go back to your matches.</ErrorState>;
}
