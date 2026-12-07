import { promises as dns } from "node:dns";

export interface MxResult {
  /** false: the domain has no MX. null: the lookup failed, so nothing is known. */
  hasMx: boolean | null;
  /** Preferred host first (lowest priority number). */
  hosts: string[];
  error?: string;
}

export type ResolveMx = (domain: string) => Promise<{ exchange: string; priority: number }[]>;

const NO_RECORD = new Set(["ENODATA", "ENOTFOUND", "NXDOMAIN"]);

export async function lookupMx(domain: string, resolve: ResolveMx = (d) => dns.resolveMx(d)): Promise<MxResult> {
  try {
    const rows = (await resolve(domain)).filter((r) => r.exchange && r.exchange !== ".");
    const hosts = [...new Set(rows.sort((a, b) => a.priority - b.priority).map((r) => r.exchange.toLowerCase().replace(/\.$/, "")))];
    return { hasMx: hosts.length > 0, hosts };
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    if (NO_RECORD.has(code)) return { hasMx: false, hosts: [] };
    return { hasMx: null, hosts: [], error: code || "lookup_failed" };
  }
}
