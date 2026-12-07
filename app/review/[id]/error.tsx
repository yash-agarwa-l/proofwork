"use client";

import Link from "next/link";
import { ErrorState } from "@/components/ui";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <ErrorState title="This email did not load" retry={reset}>
      Your edits are saved. Try again, or <Link href="/review" className="underline">go back to your drafts</Link>.
    </ErrorState>
  );
}
