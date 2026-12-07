// Deterministic, built only from facts we hold. Never says the contact knows the founder.
import type { WarmPath } from "./match";

export interface IntroInput { candidateName: string; founderName: string; startupName: string; path: WarmPath }

const first = (n: string) => n.trim().split(/\s+/)[0] ?? n;

export function buildIntro({ candidateName, founderName, startupName, path }: IntroInput): { message: string; blurb: string } {
  const c = first(path.contactName);
  const f = first(founderName);
  const link = path.kind === "college" ? `I saw that ${founderName} studied at ${path.shared}, and I think you did too.`
    : path.kind === "company" ? `I saw that ${founderName} used to work at ${path.shared}, and I think you have a link to it too.`
      : `I saw that ${founderName} is part of ${path.shared}, and I think you are too.`;
  const message = [
    `Hi ${c},`,
    `I would like to get in touch with ${founderName} at ${startupName}. ${link}`,
    `Do you happen to know ${f}? If you do, would you be open to a short intro? If not, no problem at all.`,
    `Thank you,\n${candidateName || "Me"}`,
  ].join("\n\n");
  const blurb = `${candidateName || "A friend"} would value an introduction to ${founderName} at ${startupName}.`;
  return { message, blurb };
}
