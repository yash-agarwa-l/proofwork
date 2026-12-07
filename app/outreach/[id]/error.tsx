"use client";

import { ErrorState } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <ErrorState title="This page did not load" retry={reset}>Your emails are saved. Try again, and if it keeps failing, reload the page.</ErrorState>;
}
