import { desc } from "drizzle-orm";
import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui";
import { getDb, schema } from "@/db/client";
import { getEnv } from "@/lib/env";
import { getCandidate, isOwner } from "@/lib/session";
import { DeleteMyData, OwnerSignIn, SuppressionList } from "./controls";

export const metadata: Metadata = { title: "Settings" };

const PROVIDER = { template: "Templates, no AI", groq: "Groq", ollama: "Ollama on this machine" };

export default async function SettingsPage() {
  const env = getEnv();
  const [candidate, owner] = [await getCandidate(), await isOwner()];
  const suppressed = owner ? await (await getDb()).select().from(schema.suppression).orderBy(desc(schema.suppression.createdAt)) : [];
  const rows = [
    ["Demo mode", env.DEMO_MODE ? "On. Every email goes to the demo inbox." : "Off. Emails go to real founders."],
    ["Sending", env.MAIL_TRANSPORT === "gmail" ? "Through Gmail" : "Simulated. Nothing leaves this app."],
    ["Daily limit", `${env.DAILY_SEND_CAP} emails for the whole app`],
    ["Drafts written by", PROVIDER[env.LLM_PROVIDER]],
  ];
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid max-w-2xl gap-6">
        <Card>
          <dl className="grid gap-3 text-sm">
            {rows.map(([k, v]) => <div key={k} className="grid gap-1 sm:grid-cols-[10rem_1fr]"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </Card>
        <Card className="grid gap-4"><h2 className="font-display text-3xl">Owner access</h2><OwnerSignIn owner={owner} /></Card>
        {owner && <Card className="grid gap-4"><h2 className="font-display text-3xl">Do not contact</h2><SuppressionList items={suppressed.map((s) => ({ value: s.value, reason: s.reason }))} /></Card>}
        {candidate && <Card className="grid gap-4"><h2 className="font-display text-3xl">Your data</h2><DeleteMyData /></Card>}
      </div>
    </>
  );
}
