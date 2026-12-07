"use client";

import { ErrorState } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <ErrorState title="Your profile did not load" retry={reset}>
      Nothing you saved is lost. Try again, and if it keeps failing, go back to the home page and start again.
    </ErrorState>
  );
}
