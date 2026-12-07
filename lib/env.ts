import { z } from "zod";

const Env = z.object({
  DATABASE_URL: z.string().optional(),
  APP_BASE_URL: z.string().default("http://localhost:3000"),
  OWNER_PASSCODE: z.string().optional(),
  LLM_PROVIDER: z.enum(["template", "groq", "ollama"]).default("template"),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default("openai/gpt-oss-120b"),
  OLLAMA_BASE_URL: z.string().default("http://localhost:11434"),
  OLLAMA_MODEL: z.string().default("llama3.2"),
  GITHUB_TOKEN: z.string().optional(),
  MAIL_TRANSPORT: z.enum(["simulated", "gmail"]).default("simulated"),
  GMAIL_USER: z.string().optional(),
  GMAIL_APP_PASSWORD: z.string().optional(),
  /** Anything except the exact string "false" keeps demo mode on. */
  DEMO_MODE: z.string().default("true").transform((v) => v !== "false"),
  SEND_ALLOWLIST: z.string().default("").transform((v) => v.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)),
  ALLOW_REAL_SENDS: z.string().optional(),
  DAILY_SEND_CAP: z.coerce.number().int().positive().default(15),
  CRON_SECRET: z.string().optional(),
  PROOF_PAGE_TTL_DAYS: z.coerce.number().int().positive().default(30),
});
export type Env = z.infer<typeof Env>;

/** Read on every call so tests can change process.env. Throws on an unsafe combination. */
export function getEnv(): Env {
  const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ""));
  const env = Env.parse(raw);
  // A localhost address copied into Vercel would put dead links in every email.
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (process.env.VERCEL && host && /^https?:\/\/(localhost|127\.)/.test(env.APP_BASE_URL)) env.APP_BASE_URL = `https://${host}`;
  if (!env.DEMO_MODE && env.ALLOW_REAL_SENDS !== "yes-i-understand") {
    throw new Error("DEMO_MODE=false also needs ALLOW_REAL_SENDS=yes-i-understand.");
  }
  if (env.MAIL_TRANSPORT === "gmail") {
    if (!env.GMAIL_USER || !env.GMAIL_APP_PASSWORD) throw new Error("MAIL_TRANSPORT=gmail needs GMAIL_USER and GMAIL_APP_PASSWORD.");
    if (env.DEMO_MODE && env.SEND_ALLOWLIST.length === 0) throw new Error("Demo mode with Gmail needs SEND_ALLOWLIST.");
  }
  return env;
}
