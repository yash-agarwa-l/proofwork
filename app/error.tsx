"use client";

import { ErrorState } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <ErrorState retry={reset} />;
}
