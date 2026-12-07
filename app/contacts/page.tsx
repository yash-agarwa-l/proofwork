import type { Metadata } from "next";
import Link from "next/link";
import { buttonStyles } from "@/components/ui/button-styles";
import { PageHeader } from "@/components/ui";
import { requireCandidatePage } from "@/lib/session";
import { listContacts } from "@/lib/warmpath/service";
import { ContactsClient } from "./contacts-client";

export const metadata: Metadata = { title: "Contacts" };
export const dynamic = "force-dynamic";

export default async function ContactsPage() {
  const candidate = await requireCandidatePage();
  const contacts = await listContacts(candidate.id);
  return (
    <div>
      <PageHeader title="Your contacts" description="People you know. If one shares a college, company or community with a founder, you can ask for an intro first."
        actions={<Link href="/matches" className={buttonStyles({ variant: "secondary" })}>Back to matches</Link>} />
      <ContactsClient initial={contacts} />
    </div>
  );
}
