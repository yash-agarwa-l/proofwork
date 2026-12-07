"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { api } from "@/lib/api";

export function StartButtons({ hasProfile }: { hasProfile: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();

  async function start(from: "sample" | "blank") {
    setBusy(from);
    setError(undefined);
    try {
      const { next } = await api<{ next: string }>("/api/session", { method: "POST", body: { from } });
      router.push(next);
      router.refresh(); // the same page must load again for the new profile
    } catch (e) {
      setError((e as Error).message);
      setBusy(undefined);
    }
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-3">
        {hasProfile && <Button size="lg" onClick={() => router.push("/matches")}>Continue</Button>}
        <Button size="lg" variant={hasProfile ? "secondary" : "primary"} disabled={Boolean(busy)} onClick={() => start("sample")}>
          {busy === "sample" ? "Setting up…" : "Try with sample CV"}
        </Button>
        <Button size="lg" variant="secondary" disabled={Boolean(busy)} onClick={() => start("blank")}>
          {busy === "blank" ? "Setting up…" : "Start with my CV"}
        </Button>
      </div>
      {error && <Notice tone="flag">{error}</Notice>}
    </div>
  );
}
