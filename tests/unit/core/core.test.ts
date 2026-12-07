import { cookieJar } from "../../helpers/session";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { candidateFactRefs, founderFactRefs, normalize, sameValue } from "@/lib/facts";
import { complete } from "@/lib/llm";
import { getCandidate, isOwner, maskEmail, signInOwner, startSession } from "@/lib/session";
import { seedBasic } from "../../fixtures";
import { setupTestDb } from "../../helpers/db";

const t = setupTestDb();
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("environment guard", () => {
  it("keeps demo mode on unless told exactly false", () => {
    vi.stubEnv("DEMO_MODE", "no");
    expect(getEnv().DEMO_MODE).toBe(true);
  });
  it("does not put localhost links in emails sent from Vercel", () => {
    vi.stubEnv("APP_BASE_URL", "http://localhost:3000");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "app.example.com");
    expect(getEnv().APP_BASE_URL).toBe("http://localhost:3000");
    vi.stubEnv("VERCEL", "1");
    expect(getEnv().APP_BASE_URL).toBe("https://app.example.com");
  });
  it("refuses real sends without the second switch", () => {
    vi.stubEnv("DEMO_MODE", "false");
    expect(() => getEnv()).toThrow(/ALLOW_REAL_SENDS/);
  });
  it("refuses Gmail in demo mode without an allowlist", () => {
    vi.stubEnv("MAIL_TRANSPORT", "gmail"); vi.stubEnv("GMAIL_USER", "a@example.com"); vi.stubEnv("GMAIL_APP_PASSWORD", "x"); vi.stubEnv("SEND_ALLOWLIST", "");
    expect(() => getEnv()).toThrow(/SEND_ALLOWLIST/);
  });
});

describe("facts", () => {
  it("normalises college aliases", () => {
    const thapar = "Thapar Institute of Engineering & Technology";
    expect(normalize("education", "TIET")).toBe(thapar);
    expect(normalize("education", "B.E. Computer Engineering, TIET, 2026")).toBe(thapar);
    expect(sameValue("education", "Thapar Institute of Engineering and Technology", thapar)).toBe(true);
    expect(normalize("education", "Unknown College")).toBe("Unknown College");
  });
  it("leaves out unconfirmed and unsourced facts", async () => {
    const d = await seedBasic(t.db);
    expect(candidateFactRefs(d.facts).some((f) => f.text.includes("Razorpay"))).toBe(false);
    const refs = founderFactRefs({ ...d.founder, factSources: {} }, d.startup);
    expect(refs.map((r) => r.id)).toEqual([`founder:${d.founder.id}:name`]);
  });
});

describe("sessions", () => {
  it("keeps visitors apart and stores no raw token", async () => {
    cookieJar.clear();
    const a = await startSession();
    const jarA = cookieJar.save();
    cookieJar.clear();
    expect(await getCandidate()).toBeNull();
    const b = await startSession();
    expect((await getCandidate())?.id).toBe(b.id);
    cookieJar.load(jarA);
    expect((await getCandidate())?.id).toBe(a.id);
    expect([...jarA.values()]).not.toContain(a.sessionHash);
  });
  it("unlocks owner actions only with the right passcode", async () => {
    cookieJar.clear();
    expect(await isOwner()).toBe(false);
    vi.stubEnv("OWNER_PASSCODE", "correct horse battery");
    await expect(signInOwner("wrong")).rejects.toThrow();
    await signInOwner("correct horse battery");
    expect(await isOwner()).toBe(true);
  });
  it("masks addresses", () => expect(maskEmail("asha.rao@ledgerly.example")).toBe("a•••@ledgerly.example"));
});

describe("llm", () => {
  const args = { feature: "test", system: "s", user: "u", schema: z.object({ n: z.number() }), fallback: () => ({ n: 0 }) };
  const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 5, completion_tokens: 2 } }));

  it("uses the template without calling out", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const r = await complete(args);
    expect(r.data).toEqual({ n: 0 }); expect(r.usage.provider).toBe("template"); expect(fetch).not.toHaveBeenCalled();
  });
  it("retries once on an invalid reply", async () => {
    vi.stubEnv("LLM_PROVIDER", "groq"); vi.stubEnv("GROQ_API_KEY", "k");
    const fetch = vi.fn().mockResolvedValueOnce(reply("{}")).mockResolvedValueOnce(reply('{"n":7}')); vi.stubGlobal("fetch", fetch);
    const r = await complete(args);
    expect(r.data).toEqual({ n: 7 }); expect(r.usage.inputTokens).toBe(10); expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("falls back on a rate limit", async () => {
    vi.stubEnv("LLM_PROVIDER", "groq"); vi.stubEnv("GROQ_API_KEY", "k");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 429 })));
    const r = await complete(args);
    expect(r.data).toEqual({ n: 0 }); expect(r.fellBackBecause).toMatch(/rate limit/);
  });
  it("works with Ollama", async () => {
    vi.stubEnv("LLM_PROVIDER", "ollama");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: { content: '{"n":3}' }, prompt_eval_count: 4, eval_count: 1 }))));
    expect((await complete(args)).data).toEqual({ n: 3 });
  });
});
