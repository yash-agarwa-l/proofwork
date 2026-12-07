import "../../helpers/session";
import { afterEach, expect, it, vi } from "vitest";
import { getStarters, unsupportedPraise } from "@/lib/starters";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("uses only confirmed overlap, and drops a starter the model invents", async () => {
  const d = await seedBasic(t.db);
  const plain = await getStarters(d.candidate, d.founder.id);
  expect(plain.starters).toHaveLength(3);
  expect(plain.starters.every((s) => s.sources.length > 0)).toBe(true);
  // Razorpay is shared, but the candidate has not confirmed it.
  expect(JSON.stringify(plain)).not.toContain("Razorpay");

  vi.stubEnv("LLM_PROVIDER", "groq");
  vi.stubEnv("GROQ_API_KEY", "k");
  const factIds = [plain.starters[0]!.sources[0]!.id];
  const content = JSON.stringify({ starters: [{ text: "Congratulations on your Series B. What comes next for you?", factIds }] });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content } }], usage: {} }))));
  const ai = await getStarters(d.candidate, d.founder.id);
  expect(JSON.stringify(ai)).not.toContain("Series B");
  expect(ai.starters.length).toBeGreaterThan(0);
});

it("refuses praise that no fact supports", () => {
  expect(unsupportedPraise("Your launch highlights rapid growth.", ["Launched on YC"])).toEqual(["rapid", "growth"]);
  expect(unsupportedPraise("How did you handle the growth?", ["Revenue growth was 40%"])).toEqual([]);
});
