import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { requireCandidate } from "@/lib/session";
import { addContact, deleteAllContacts, listContacts } from "@/lib/warmpath/service";

export const dynamic = "force-dynamic";

const Contact = z.object({ id: z.string(), name: z.string(), college: z.string().nullable(), company: z.string().nullable(), community: z.string().nullable() });
const opt = z.string().trim().max(200).optional().transform((v) => v || null);
const Input = z.object({ name: z.string().trim().min(1).max(200), college: opt, company: opt, community: opt });

export const GET = route(async () => {
  const c = await requireCandidate();
  return json(z.object({ contacts: z.array(Contact) }), { contacts: await listContacts(c.id) });
});

export const POST = route(async (req: Request) => {
  const c = await requireCandidate();
  const created = await addContact(c.id, await readJson(req, Input));
  return json(z.object({ contact: Contact.nullable(), duplicate: z.boolean() }), { contact: created, duplicate: !created });
});

export const DELETE = route(async () => {
  const c = await requireCandidate();
  await deleteAllContacts(c.id);
  return json(z.object({ ok: z.boolean() }), { ok: true });
});
