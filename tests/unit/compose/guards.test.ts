import "../../helpers/session";
import { expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { outreach } from "@/db/schema";
import { canSend, composeDraft, saveDraft } from "@/lib/compose/service";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();

it("writes a draft from real matches that describes the work and can be sent, and checks an edited subject", async () => {
  const d = await seedBasic(t.db);
  const draft = await composeDraft(d.candidate, d.founder.id, "advice");
  expect(draft.body).toContain('My change "Faster offset commits in Kafka" was merged into apache/kafka');
  expect(canSend(draft)).toEqual({ ok: true, problems: [] });

  const bad = await saveDraft(d.candidate, draft.id, { subject: "Congrats on the Series B, Ledgerly" });
  expect(bad.lint.errors.map((e) => e.rule)).toContain("subject_source");
  expect(canSend(bad).ok).toBe(false);
  const good = await saveDraft(d.candidate, draft.id, { subject: "Dev Mehta, a question about Ledgerly" });
  expect(canSend(good)).toEqual({ ok: true, problems: [] });

  // A save that started before the send must not change the record once the email is on its way.
  const saving = saveDraft(d.candidate, draft.id, { subject: "Late change for Ledgerly" });
  await t.db.update(outreach).set({ status: "sending" }).where(eq(outreach.id, draft.id));
  await saving.catch((e) => expect(e.status).toBe(409));
  await expect(saveDraft(d.candidate, draft.id, { subject: "Later change for Ledgerly" })).rejects.toMatchObject({ status: 409 });
});
