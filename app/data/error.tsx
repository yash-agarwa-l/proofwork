"use client";

import { Button, Notice } from "@/components/ui";

export default function DataError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="grid justify-items-start gap-4">
      <Notice tone="flag">We could not load this page.</Notice>
      <Button variant="secondary" onClick={reset}>Try again</Button>
    </div>
  );
}
