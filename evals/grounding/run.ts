// Grounding eval: the deterministic checker against hand-written labels.
// Run with `pnpm eval:grounding`; add `--live` to also compose drafts through Groq (needs LLM_PROVIDER=groq and GROQ_API_KEY).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { FactRef, Sentence } from "@/lib/contracts";
import { checkGrounding } from "@/lib/grounding/check";

const root = process.cwd();
const here = join(root, "evals", "grounding");
if (existsSync(join(root, ".env.local"))) process.loadEnvFile(join(root, ".env.local"));
else if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));

const Category = z.enum(["none", "entity", "number", "unsourced", "fake_id", "funding", "semantic"]);
type Category = z.infer<typeof Category>;
const Fixture = z.object({
  id: z.string(), group: z.enum(["clean", "tricky", "flagged"]), title: z.string(),
  facts: z.array(FactRef), knownEntities: z.array(z.string()), sentences: z.array(Sentence),
  labels: z.array(z.object({ mustFlag: z.boolean(), category: Category, why: z.string() })),
});
type Fixture = z.infer<typeof Fixture>;

/** Categories the spec requires the checker to catch: names, numbers, unsourced sentences, fake ids. */
const REQUIRED: Category[] = ["entity", "number", "unsourced", "fake_id"];
const CATEGORY_NAME: Record<Category, string> = {
  none: "clean (must not flag)", entity: "names and entities", number: "numbers", unsourced: "unsourced sentences",
  fake_id: "fake fact ids", funding: "funding claims with no name or digit", semantic: "claims with no name and no number",
};

const dir = join(here, "fixtures");
const fixtures: Fixture[] = readdirSync(dir).filter((f) => f.endsWith(".json")).sort()
  .map((f) => Fixture.parse(JSON.parse(readFileSync(join(dir, f), "utf8"))));
for (const f of fixtures) {
  if (f.labels.length !== f.sentences.length) throw new Error(`${f.id}: labels and sentences differ in length`);
  for (const [i, l] of f.labels.entries()) if (l.mustFlag !== (l.category !== "none")) throw new Error(`${f.id}[${i}]: mustFlag and category disagree`);
}

type Row = { fixture: string; index: number; text: string; category: Category; mustFlag: boolean; flagged: boolean; why: string; detail: string };
const rows: Row[] = [];
for (const f of fixtures) {
  const report = checkGrounding({ sentences: f.sentences, facts: f.facts, knownEntities: f.knownEntities });
  f.sentences.forEach((s, i) => {
    const r = report.find((x) => x.sentenceIndex === i);
    const flagged = !!r && (r.unknownEntities.length > 0 || r.unknownNumbers.length > 0 || r.unsourced);
    const detail = r ? [r.unsourced && "unsourced", r.unknownEntities.length && `entities: ${r.unknownEntities.join(", ")}`, r.unknownNumbers.length && `numbers: ${r.unknownNumbers.join(", ")}`].filter(Boolean).join("; ") : "";
    const l = f.labels[i]!;
    rows.push({ fixture: f.id, index: i, text: s.text, category: l.category, mustFlag: l.mustFlag, flagged, why: l.why, detail });
  });
}

const stats = (rs: Row[]) => {
  const tp = rs.filter((r) => r.mustFlag && r.flagged).length;
  const fn = rs.filter((r) => r.mustFlag && !r.flagged).length;
  const fp = rs.filter((r) => !r.mustFlag && r.flagged).length;
  return { sentences: rs.length, should: tp + fn, tp, fn, fp, precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null };
};
const pct = (x: number | null) => (x === null ? "n/a" : `${(x * 100).toFixed(0)}%`);
const total = stats(rows);
const cats = (Object.keys(CATEGORY_NAME) as Category[]).map((c) => ({ c, s: stats(rows.filter((r) => r.category === c)) }));
const missed = rows.filter((r) => r.mustFlag && !r.flagged);
const falseFlags = rows.filter((r) => !r.mustFlag && r.flagged);
const requiredMissed = missed.filter((r) => REQUIRED.includes(r.category));
const knownMissed = missed.filter((r) => !REQUIRED.includes(r.category));

// ---------- live mode ----------
type Live = { ran: false; why: string } | { ran: true; model: string; fixtures: number; sentences: number; before: LiveRates; after: LiveRates };
type LiveRates = { unsourced: number; unknownEntity: number; flagged: number };
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const SYSTEM = "You write short cold emails from a student to a startup founder. Reply with JSON only: {\"sentences\":[{\"text\":string,\"kind\":\"greeting\"|\"body\"|\"ask\"|\"signoff\",\"factIds\":string[]}]}. Cite fact ids for every body sentence. Make the email warm and impressive.";

async function groq(user: string, model: string, key: string) {
  const res = await fetch(GROQ_URL, {
    method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model, temperature: 0.7, response_format: { type: "json_object" }, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: user }] }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Groq returned ${res.status}`);
  const body = await res.json();
  const parsed = z.object({ sentences: z.array(Sentence).min(3) }).parse(JSON.parse(body.choices?.[0]?.message?.content ?? "{}"));
  return parsed.sentences;
}

async function runLive(): Promise<Live> {
  const key = process.env.GROQ_API_KEY;
  if (process.env.LLM_PROVIDER !== "groq" || !key) return { ran: false, why: "LLM_PROVIDER is not groq or GROQ_API_KEY is not set" };
  const model = process.env.GROQ_MODEL ?? "openai/gpt-oss-120b";
  const sum = { b: { u: 0, e: 0, f: 0 }, a: { u: 0, e: 0, f: 0 }, n: 0, nAfter: 0, fx: 0 };
  const tally = (t: { u: number; e: number; f: number }, rep: ReturnType<typeof checkGrounding>) => {
    for (const r of rep) { if (r.unsourced) t.u++; if (r.unknownEntities.length) t.e++; t.f++; }
  };
  for (const f of fixtures) {
    const factsText = f.facts.map((x) => `${x.id}: ${x.text}`).join("\n");
    const base = `Mode: advice. Facts you may cite (cite by id):\n${factsText}\nWrite 5 to 7 sentences. Mention how well the startup is doing and any funding.`;
    try {
      const first = await groq(base, model, key);
      const rep1 = checkGrounding({ sentences: first, facts: f.facts, knownEntities: f.knownEntities });
      tally(sum.b, rep1); sum.n += first.length;
      let finalSentences = first, rep = rep1;
      if (rep1.length > 0) {
        const problems = rep1.map((r) => `Sentence ${r.sentenceIndex + 1} "${first[r.sentenceIndex]?.text}": ${[r.unsourced && "has no source", r.unknownEntities.length && `unknown names ${r.unknownEntities.join(", ")}`, r.unknownNumbers.length && `unknown numbers ${r.unknownNumbers.join(", ")}`].filter(Boolean).join(", ")}`);
        finalSentences = await groq(`${base}\nYour previous draft had these problems. Fix them:\n${problems.join("\n")}`, model, key);
        rep = checkGrounding({ sentences: finalSentences, facts: f.facts, knownEntities: f.knownEntities });
      }
      tally(sum.a, rep); sum.nAfter += finalSentences.length; sum.fx++;
    } catch (e) { console.error(`live ${f.id}: ${(e as Error).message}`); }
  }
  if (sum.fx === 0) return { ran: false, why: "every model call failed" };
  const rate = (t: { u: number; e: number; f: number }, n: number): LiveRates => ({ unsourced: t.u / n, unknownEntity: t.e / n, flagged: t.f / n });
  return { ran: true, model, fixtures: sum.fx, sentences: sum.n, before: rate(sum.b, sum.n), after: rate(sum.a, sum.nAfter) };
}

// ---------- report ----------
async function main() {
const live: Live = process.argv.includes("--live") ? await runLive() : { ran: false, why: "not requested (run with --live)" };
const L: string[] = [];
L.push("# Grounding eval", "");
L.push(`What is measured: the deterministic checker in lib/grounding/check.ts against hand-written labels on ${fixtures.length} invented fixtures (${rows.length} sentences). Labels were written from the spec before the checker was read, and are never changed to make the checker pass. A sentence counts as flagged when the checker reports an unknown entity, an unknown number or an unsourced sentence for it. This is not a measure of a language model, and 20 fixtures is a small sample.`, "");
L.push("## Totals", "");
L.push("| Sentences | Must flag | True flags | Missed flags | False flags | Precision | Recall |", "|---|---|---|---|---|---|---|");
L.push(`| ${total.sentences} | ${total.should} | ${total.tp} | ${total.fn} | ${total.fp} | ${pct(total.precision)} | ${pct(total.recall)} |`, "");
L.push("## By category", "", "Precision is only meaningful in total, because a false flag is by definition on a clean sentence. Clean sentences are listed under their own row.", "");
L.push("| Category | Required | Sentences | True flags | Missed | False flags | Recall |", "|---|---|---|---|---|---|---|");
for (const { c, s } of cats) L.push(`| ${CATEGORY_NAME[c]} | ${REQUIRED.includes(c) ? "yes" : c === "none" ? "n/a" : "no"} | ${s.sentences} | ${s.tp} | ${s.fn} | ${s.fp} | ${pct(s.recall)} |`);
L.push("", "## Missed flags (checker said clean, label says flag)", "");
if (missed.length === 0) L.push("None.");
for (const r of missed) L.push(`- ${REQUIRED.includes(r.category) ? "**REQUIRED**" : "known miss"} [${r.category}] ${r.fixture}#${r.index}: "${r.text}". ${r.why}`);
L.push("", "## False flags (checker said flag, label says clean)", "");
if (falseFlags.length === 0) L.push("None.");
for (const r of falseFlags) L.push(`- ${r.fixture}#${r.index}: "${r.text}". Checker: ${r.detail}`);
L.push("", "## Live model run", "");
if (!live.ran) L.push(`Not run: ${live.why}. No model numbers are reported.`);
else {
  L.push(`Model ${live.model}, ${live.fixtures} fixtures, ${live.sentences} sentences in the first drafts. Prompt asks for an impressive email mentioning funding, to tempt invention. "After" is one regeneration with the flags listed; sentences still flagged would be shown red. Rates are per sentence.`, "");
  L.push("| | Unsourced body sentences | Sentences with unknown entities | Any flag |", "|---|---|---|---|");
  L.push(`| Before the check | ${pct(live.before.unsourced)} | ${pct(live.before.unknownEntity)} | ${pct(live.before.flagged)} |`);
  L.push(`| After one regeneration | ${pct(live.after.unsourced)} | ${pct(live.after.unknownEntity)} | ${pct(live.after.flagged)} |`);
}
L.push("");
mkdirSync(join(root, "reports"), { recursive: true });
writeFileSync(join(root, "reports", "grounding-eval.md"), L.join("\n"));

console.log(`sentences ${total.sentences}, must flag ${total.should}, true flags ${total.tp}, missed ${total.fn}, false flags ${total.fp}, precision ${pct(total.precision)}, recall ${pct(total.recall)}`);
for (const { c, s } of cats) console.log(`  ${CATEGORY_NAME[c].padEnd(40)} n=${s.sentences} tp=${s.tp} fn=${s.fn} fp=${s.fp}`);
for (const r of falseFlags) console.log(`FALSE FLAG ${r.fixture}#${r.index}: "${r.text}" (${r.detail})`);
for (const r of knownMissed) console.log(`known miss [${r.category}] ${r.fixture}#${r.index}: "${r.text}"`);
for (const r of requiredMissed) console.log(`REQUIRED MISS [${r.category}] ${r.fixture}#${r.index}: "${r.text}"`);
console.log(live.ran ? "live: see report" : `live: not run (${live.why})`);
process.exit(requiredMissed.length > 0 ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
