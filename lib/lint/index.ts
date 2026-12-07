import banned from "@/data/lint/banned.json";
import type { LintReport, Sentence } from "@/lib/contracts";

type Issue = { rule: string; message: string };
type Banned = { phrase: string; severity: "error" | "warning"; suggestion: string };

export const MAX_BODY_WORDS = 120;
export const MAX_SUBJECT_CHARS = 60;
export const MAX_LINKS = 2;

const straight = (s: string) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const phrases = (banned.phrases as Banned[]).map((b) => ({
  ...b,
  re: new RegExp(`(?<![\\p{L}\\p{N}])${escape(straight(b.phrase)).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "iu"),
}));

export const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
export const countLinks = (text: string) => (text.match(/https?:\/\/\S+|\bwww\.\S+/gi) ?? []).length;

/** Banned phrases, exclamation marks and links in one piece of text. Used by the template to vet its own sentences. */
export function lintText(text: string): LintReport {
  const t = straight(text);
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const hits = phrases.filter((b) => b.re.test(t));
  // "passionate about" already covers "passionate".
  for (const b of hits) {
    if (hits.some((o) => o !== b && o.phrase.length > b.phrase.length && o.phrase.includes(b.phrase))) continue;
    (b.severity === "error" ? errors : warnings).push({ rule: "banned_phrase", message: `Avoid "${b.phrase}". ${b.suggestion}` });
  }
  if ((t.match(/!/g) ?? []).length > 1) errors.push({ rule: "exclamation", message: "Use at most one exclamation mark." });
  return { errors, warnings };
}

export type LintInput = {
  subject: string;
  sentences: Sentence[];
  /** The full rendered body. When given, links are counted in it. */
  body?: string;
  founderFirstName: string;
  startupName: string;
};

/** Rule-based checks. Errors block sending, warnings do not. */
export function lintDraft(input: LintInput): LintReport {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const { subject, sentences, founderFirstName, startupName } = input;
  const text = sentences.map((s) => s.text).join(" ");
  const all = `${subject}\n${input.body ?? text}`;

  const words = wordCount(text);
  if (words > MAX_BODY_WORDS) errors.push({ rule: "body_length", message: `The body has ${words} words. Keep it to ${MAX_BODY_WORDS} or fewer.` });
  if (subject.trim() === "") errors.push({ rule: "subject_empty", message: "Add a subject." });
  else if (subject.length > MAX_SUBJECT_CHARS) errors.push({ rule: "subject_length", message: `The subject has ${subject.length} characters. Keep it to ${MAX_SUBJECT_CHARS} or fewer.` });

  const first = founderFirstName.trim();
  if (first && !new RegExp(`(?<![\\p{L}\\p{N}])${escape(first)}(?![\\p{L}\\p{N}])`, "u").test(text)) {
    const wrongCase = new RegExp(`(?<![\\p{L}\\p{N}])${escape(first)}(?![\\p{L}\\p{N}])`, "iu").test(text);
    errors.push({ rule: "founder_name", message: wrongCase ? `Spell the founder's first name as "${first}".` : `Use the founder's first name, "${first}".` });
  }
  const startup = startupName.trim();
  if (startup) {
    const re = (flags: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(startup)}(?![\\p{L}\\p{N}])`, flags);
    if (!re("u").test(`${text} ${subject}`)) {
      if (re("iu").test(`${text} ${subject}`)) errors.push({ rule: "startup_name", message: `Spell the startup as "${startup}".` });
      else errors.push({ rule: "startup_name", message: `Name the startup, "${startup}".` });
    }
  }

  const asks = sentences.filter((s) => s.kind === "ask").length;
  if (asks !== 1) errors.push({ rule: "one_ask", message: asks === 0 ? "Add one clear ask." : `There are ${asks} asks. Keep one.` });

  const links = countLinks(all);
  if (links > MAX_LINKS) errors.push({ rule: "links", message: `There are ${links} links. Use at most ${MAX_LINKS}.` });
  if (/\b(attached|attachment|attachments|enclosed)\b/i.test(all)) errors.push({ rule: "attachment", message: "Do not mention attachments. Link to the proof page instead." });

  const t = lintText(all);
  for (const e of t.errors) errors.push(e);
  for (const w of t.warnings) warnings.push(w);
  return { errors, warnings };
}
