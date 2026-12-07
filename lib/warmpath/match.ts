// Pure and browser-safe.
import { key, normalize, sameValue, sourceOf } from "@/lib/facts";

export interface ContactView { id: string; name: string; college: string | null; company: string | null; community: string | null }
export interface WarmFounder { fullName: string; role?: string | null; education: string[]; priorCompanies: string[]; communities: string[]; factSources: Record<string, string> }
export interface WarmPath {
  contactId: string;
  contactName: string;
  kind: "college" | "company" | "community";
  shared: string;
  /** What the founder's facts say. */
  founderFact: string;
  /** What the contact's row says. */
  contactFact: string;
  reason: string;
}

/** Almost every founder in the data has YC, so it is not evidence of a path. */
const isYc = (v: string) => key(normalize("community", v)) === "yc";

export function warmPaths(contacts: ContactView[], f: WarmFounder): WarmPath[] {
  const out: WarmPath[] = [];
  const check = (c: ContactView, kind: WarmPath["kind"], cv: string | null, fk: "education" | "company" | "community", field: "education" | "prior_companies" | "communities", values: string[]) => {
    if (!cv) return;
    if (kind === "community" && isYc(cv)) return;
    const i = values.findIndex((v, idx) => sourceOf(f, field, idx) && sameValue(fk, v, cv) && !(kind === "community" && isYc(v)));
    if (i < 0) return;
    const shared = normalize(fk, values[i]!);
    const [founderFact, contactFact, reason] = kind === "college"
      ? [`studied at ${shared}`, `studied at ${shared}`, `${c.name} also studied at ${shared}`]
      : kind === "company"
        ? [`worked at ${shared}`, `works or worked at ${shared}`, `${c.name} is linked to ${shared}, where ${f.fullName} worked`]
        : [`is part of ${shared}`, `is part of ${shared}`, `${c.name} is also part of ${shared}`];
    out.push({ contactId: c.id, contactName: c.name, kind, shared, founderFact, contactFact, reason });
  };
  for (const c of contacts) {
    check(c, "college", c.college, "education", "education", f.education);
    check(c, "company", c.company, "company", "prior_companies", f.priorCompanies);
    check(c, "community", c.community, "community", "communities", f.communities);
  }
  const order = { college: 0, company: 1, community: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}
