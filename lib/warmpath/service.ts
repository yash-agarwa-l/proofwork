import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { key } from "@/lib/facts";
import { notFound } from "@/lib/http";
import { parseContactsCsv, type ContactInput } from "./parse";
import type { ContactView } from "./match";

const dedupeKey = (c: ContactInput) => [c.name, c.company ?? "", c.college ?? ""].map(key).join("|");

export async function listContacts(candidateId: string): Promise<ContactView[]> {
  const db = await getDb();
  const rows = await db.select().from(schema.contact).where(eq(schema.contact.candidateId, candidateId));
  return rows.map((r) => ({ id: r.id, name: r.name, college: r.college, company: r.company, community: r.community })).sort((a, b) => a.name.localeCompare(b.name));
}

export interface ImportPreview { added: number; duplicates: number; skipped: number; sample: ContactInput[] }

/** Counts what would be saved. With `save`, saves the new rows. */
export async function importContacts(candidateId: string, text: string, save: boolean): Promise<ImportPreview> {
  const { rows, skipped } = parseContactsCsv(text);
  const seen = new Set((await listContacts(candidateId)).map(dedupeKey));
  const fresh: ContactInput[] = [];
  let duplicates = 0;
  for (const r of rows) {
    const k = dedupeKey(r);
    if (seen.has(k)) duplicates++;
    else { seen.add(k); fresh.push(r); }
  }
  if (save && fresh.length > 0) {
    const db = await getDb();
    await db.insert(schema.contact).values(fresh.map((r) => ({ ...r, candidateId })));
  }
  return { added: fresh.length, duplicates, skipped, sample: fresh.slice(0, 8) };
}

export async function addContact(candidateId: string, c: ContactInput): Promise<ContactView | null> {
  if ((await listContacts(candidateId)).some((x) => dedupeKey(x) === dedupeKey(c))) return null;
  const db = await getDb();
  const [r] = await db.insert(schema.contact).values({ ...c, candidateId }).returning();
  return { id: r!.id, name: r!.name, college: r!.college, company: r!.company, community: r!.community };
}

export async function deleteContact(candidateId: string, id: string) {
  const db = await getDb();
  const rows = await db.delete(schema.contact).where(and(eq(schema.contact.candidateId, candidateId), eq(schema.contact.id, id))).returning({ id: schema.contact.id });
  if (rows.length === 0) throw notFound("Contact not found");
}

export async function deleteAllContacts(candidateId: string) {
  const db = await getDb();
  await db.delete(schema.contact).where(eq(schema.contact.candidateId, candidateId));
}
