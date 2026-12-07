"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { api } from "@/lib/api";

const DARK_PRIMARY = "!rounded-full !border-paper !bg-paper !text-ink hover:!bg-paper/85 focus-visible:!outline-paper";
const DARK_SECONDARY = "!rounded-full !border-paper/25 !bg-transparent !text-paper hover:!border-paper focus-visible:!outline-paper";

export function StartButtons({ hasProfile, onDark = false }: { hasProfile: boolean; onDark?: boolean }) {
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

  const mine = (
    <Button size="lg" variant={onDark && !hasProfile ? "primary" : "secondary"} className={onDark ? (hasProfile ? DARK_SECONDARY : DARK_PRIMARY) : undefined} disabled={Boolean(busy)} onClick={() => start("blank")}>
      {busy === "blank" ? "Setting up…" : "Start with my CV"}
    </Button>
  );

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-3">
        {hasProfile && <Button size="lg" className={onDark ? DARK_PRIMARY : undefined} onClick={() => router.push("/matches")}>Continue</Button>}
        {onDark && !hasProfile ? mine : null}
        <Button size="lg" variant={hasProfile ? "secondary" : "primary"} className={onDark ? DARK_SECONDARY : undefined} disabled={Boolean(busy)} onClick={() => start("sample")}>
          {busy === "sample" ? "Setting up…" : "Try with sample CV"}
        </Button>
        {onDark && !hasProfile ? null : mine}
      </div>
      {error && (onDark ? <p role="alert" className="rounded-sm border border-danger bg-paper px-3 py-2 text-sm text-danger">{error}</p> : <Notice tone="flag">{error}</Notice>)}
    </div>
  );
}
