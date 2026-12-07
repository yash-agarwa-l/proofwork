import "../../helpers/session";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { seed } from "@/db/seed";
import { candidate, founder } from "@/db/schema";
import profile from "@/fixtures/sample-cv/profile.json";
import { canSend, composeDraft } from "@/lib/compose/service";
import { fillWithSample } from "@/lib/sample";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();
const cv = readFileSync("fixtures/sample-cv/cv.txt", "utf8").replace(/\s+/g, " ");

it("takes each sample fact from the CV, and holds no contact details", () => {
  for (const f of profile.facts) {
    expect(cv).toContain(f.sourceSpan);
    expect(f.sourceSpan).toContain(f.value);
  }
  expect(cv + JSON.stringify(profile)).not.toMatch(/[\w.]+@[\w-]+\.\w+|\+91|\d{5}[ -]?\d{5}/);
});

it("writes a sendable email from the sample to every founder", async () => {
  await seed(t.db, { results: null });
  const [c] = await t.db.insert(candidate).values({}).returning();
  await fillWithSample(c!.id);
  const [me] = await t.db.select().from(candidate).where(eq(candidate.id, c!.id));
  const problems: string[] = [];
  for (const f of await t.db.select().from(founder)) {
    const draft = await composeDraft(me!, f.id, "apply");
    const v = canSend(draft);
    if (!v.ok) problems.push(`${f.fullName}: ${v.problems.join("; ")}`);
  }
  expect(problems).toEqual([]);
}, 120_000);
