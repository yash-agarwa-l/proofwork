// Grounding eval: the deterministic checker against hand-written labels.
// Run with `pnpm eval:grounding`; add `--live` to also compose drafts through Groq (needs LLM_PROVIDER=groq and GROQ_API_KEY).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { FactRef, Sentence } from "@/lib/contracts";
import { createPgliteDb, setDbForTests } from "../../db/client";
import { describeProblems, enforceStructure, generate } from "../../lib/compose/generate";
import type { ComposeInput } from "../../lib/contracts";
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
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One draft through the product's own prompt and structure rules. Waits out the rate limit instead of counting the template. */
async function draft(f: (typeof fixtures)[number], problems: string[]) {
  const of = (...owners: string[]) => f.facts.filter((x) => owners.includes(x.owner));
  const input: ComposeInput = { mode: "apply", candidateFacts: of("candidate"), founderFacts: of("founder", "startup"), proof: of("proof"), reasons: [] };
  const name = /^(.+?) is a founder of (.+)$/.exec(of("founder").find((x) => x.id.endsWith(":name"))?.text ?? "");
  const ctx = { founderName: name?.[1] ?? "", founderFirstName: name?.[1]?.split(" ")[0] ?? "", startupName: name?.[2] ?? "", candidateName: "" };
  for (let attempt = 0; attempt < 4; attempt++) {
    const g = await generate(input, ctx, undefined, problems);
    if (g.provider !== "template") {
      const built = enforceStructure(g.email, input, ctx);
      const report = checkGrounding({ sentences: built.sentences, facts: f.facts, knownEntities: f.knownEntities });
      return { built, report };
    }
    await pause(30_000);
  }
  throw new Error("the model did not answer after 4 tries");
}

async function runLive(): Promise<Live> {
  if (process.env.LLM_PROVIDER !== "groq" || !process.env.GROQ_API_KEY) return { ran: false, why: "LLM_PROVIDER is not groq or GROQ_API_KEY is not set" };
  // Usage rows go to a throwaway database.
  const memory = await createPgliteDb();
  setDbForTests(memory.db);
  const sum = { b: { u: 0, e: 0, f: 0 }, a: { u: 0, e: 0, f: 0 }, n: 0, nAfter: 0, fx: 0 };
  const tally = (t: { u: number; e: number; f: number }, rep: ReturnType<typeof checkGrounding>) => {
    for (const r of rep) { if (r.unsourced) t.u++; if (r.unknownEntities.length) t.e++; t.f++; }
  };
  for (const f of fixtures) {
    try {
      const first = await draft(f, []);
      const last = first.report.length > 0 ? await draft(f, describeProblems(first.built, first.report)) : first;
      tally(sum.b, first.report); sum.n += first.built.sentences.length;
      tally(sum.a, last.report); sum.nAfter += last.built.sentences.length; sum.fx++;
      for (const r of last.report) console.log(`still flagged ${f.id}: "${last.built.sentences[r.sentenceIndex]?.text}" ${[...r.unknownEntities, ...r.unknownNumbers].join(", ") || "unsourced"}`);
    } catch (e) { console.error(`live ${f.id}: ${(e as Error).message}`); }
  }
  await memory.close();
  if (sum.fx === 0) return { ran: false, why: "every model call failed" };
  const rate = (t: { u: number; e: number; f: number }, n: number): LiveRates => ({ unsourced: t.u / n, unknownEntity: t.e / n, flagged: t.f / n });
  return { ran: true, model: process.env.GROQ_MODEL ?? "openai/gpt-oss-120b", fixtures: sum.fx, sentences: sum.n, before: rate(sum.b, sum.n), after: rate(sum.a, sum.nAfter) };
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
  L.push(`Model ${live.model}, ${live.fixtures} fixtures, ${live.sentences} sentences in the first drafts. Drafts come from the product's own prompt and structure rules, with the facts of each fixture. "After" is one regeneration with the flags listed. Sentences still flagged are shown in red and block sending. Rates are per sentence, and come from the checker, so they share its known misses.`, "");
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
