import { z } from "zod";
import { getDb, schema as tables } from "@/db/client";
import { getEnv } from "@/lib/env";

export type Usage = { provider: string; model: string; inputTokens: number; outputTokens: number; latencyMs: number };

export type CompleteArgs<T extends z.ZodType> = {
  /** Shown in the cost meter, for example "compose". */
  feature: string;
  system: string;
  user: string;
  schema: T;
  /** Deterministic result, used by the template provider and whenever the model fails. */
  fallback: () => z.infer<T>;
  candidateId?: string;
};

export type Completion<T> = { data: T; usage: Usage; /** Set when a model was configured but the fallback was used. */ fellBackBecause?: string };

type Raw = { text: string; inputTokens: number; outputTokens: number };
type Message = { role: "system" | "user" | "assistant"; content: string };
const TIMEOUT_MS = 30_000;

async function callGroq(messages: Message[]): Promise<Raw> {
  const env = getEnv();
  if (!env.GROQ_API_KEY) throw new Error("GROQ_API_KEY is not set");
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${env.GROQ_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ model: env.GROQ_MODEL, messages, temperature: 0.4, response_format: { type: "json_object" } }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(res.status === 429 ? "Groq rate limit reached" : `Groq returned ${res.status}`);
  const body = await res.json();
  return { text: body.choices?.[0]?.message?.content ?? "", inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: body.usage?.completion_tokens ?? 0 };
}

async function callOllama(messages: Message[]): Promise<Raw> {
  const env = getEnv();
  const res = await fetch(`${env.OLLAMA_BASE_URL}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: env.OLLAMA_MODEL, messages, stream: false, format: "json" }),
    signal: AbortSignal.timeout(TIMEOUT_MS * 3),
  });
  if (!res.ok) throw new Error(`Ollama returned ${res.status}`);
  const body = await res.json();
  return { text: body.message?.content ?? "", inputTokens: body.prompt_eval_count ?? 0, outputTokens: body.eval_count ?? 0 };
}

async function record(feature: string, usage: Usage, candidateId?: string) {
  try {
    const db = await getDb();
    await db.insert(tables.llmUsage).values({ feature, candidateId, ...usage });
  } catch (e) {
    console.error("Could not record LLM usage", e);
  }
}

function parse<T extends z.ZodType>(text: string, schema: T): { ok: true; data: z.infer<T> } | { ok: false; error: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: "The reply was not valid JSON." };
  }
  const r = schema.safeParse(value);
  return r.success ? { ok: true, data: r.data } : { ok: false, error: z.prettifyError(r.error) };
}

/** Never throws because of the model: an error, a rate limit or two invalid replies end in `fallback`. */
export async function complete<T extends z.ZodType>(args: CompleteArgs<T>): Promise<Completion<z.infer<T>>> {
  const env = getEnv();
  const started = Date.now();
  let reason: string | undefined;

  if (env.LLM_PROVIDER !== "template") {
    const call = env.LLM_PROVIDER === "groq" ? callGroq : callOllama;
    const usage: Usage = { provider: env.LLM_PROVIDER, model: env.LLM_PROVIDER === "groq" ? env.GROQ_MODEL : env.OLLAMA_MODEL, inputTokens: 0, outputTokens: 0, latencyMs: 0 };
    const jsonSchema = JSON.stringify(z.toJSONSchema(args.schema, { io: "input" }));
    const messages: Message[] = [
      { role: "system", content: `${args.system}\n\nReply with one JSON object that matches this JSON Schema, and nothing else:\n${jsonSchema}` },
      { role: "user", content: args.user },
    ];
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const raw = await call(messages);
        usage.inputTokens += raw.inputTokens;
        usage.outputTokens += raw.outputTokens;
        const result = parse(raw.text, args.schema);
        if (result.ok) {
          usage.latencyMs = Date.now() - started;
          await record(args.feature, usage, args.candidateId);
          return { data: result.data, usage };
        }
        reason = `The model's reply did not fit the format: ${result.error}`;
        messages.push({ role: "assistant", content: raw.text }, { role: "user", content: `That reply was invalid. Fix it and reply with the full JSON object.\n${result.error}` });
      }
    } catch (e) {
      reason = e instanceof Error ? e.message : String(e);
    }
    usage.latencyMs = Date.now() - started;
    if (usage.inputTokens > 0) await record(args.feature, usage, args.candidateId);
    console.warn(`LLM fallback for ${args.feature}: ${reason}`);
  }

  const data = args.schema.parse(args.fallback()) as z.infer<T>;
  const usage: Usage = { provider: "template", model: "template", inputTokens: 0, outputTokens: 0, latencyMs: Date.now() - started };
  await record(args.feature, usage, args.candidateId);
  return { data, usage, fellBackBecause: reason };
}
