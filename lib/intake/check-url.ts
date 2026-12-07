import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

export type UrlCheck = { reachable: boolean; reason?: string; status?: number };
type Hop = { status: number; location?: string };
type Resolve = (host: string) => Promise<string[]>;
type Send = (url: URL, method: "HEAD" | "GET", signal: AbortSignal) => Promise<Hop>;

const MAX_REDIRECTS = 3;
const TOTAL_TIMEOUT_MS = 5000;

/** The 16 bytes of an IPv6 address, or null. Handles "::" and a trailing dotted IPv4. */
function ipv6Bytes(ip: string): number[] | null {
  let s = ip.split("%")[0]!.toLowerCase();
  const v4 = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const p = v4[1]!.split(".").map(Number);
    if (p.some((n) => n > 255)) return null;
    s = s.slice(0, -v4[1]!.length) + ((p[0]! << 8) | p[1]!).toString(16) + ":" + ((p[2]! << 8) | p[3]!).toString(16);
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 0) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  const out: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    const n = parseInt(g, 16);
    out.push(n >> 8, n & 255);
  }
  return out.length === 16 ? out : null;
}

function publicV4(b: [number, number, number, number]): boolean {
  const [a, c, d] = b;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false; // this network, private, loopback, multicast and reserved
  if (a === 100 && c >= 64 && c <= 127) return false; // carrier-grade NAT
  if (a === 169 && c === 254) return false; // link-local, including the 169.254.169.254 metadata address
  if (a === 172 && c >= 16 && c <= 31) return false;
  if (a === 192 && c === 168) return false;
  if (a === 192 && c === 0 && (d === 0 || d === 2)) return false;
  if (a === 198 && (c === 18 || c === 19)) return false;
  if (a === 198 && c === 51 && d === 100) return false;
  if (a === 203 && c === 0 && d === 113) return false;
  return true;
}

/** True only for a globally routable address. Anything unparseable is refused. */
export function isPublicAddress(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) {
    const p = ip.split(".").map(Number);
    return publicV4(p as [number, number, number, number]);
  }
  if (kind !== 6) return false;
  const b = ipv6Bytes(ip);
  if (!b) return false;
  const embedded = (i: number) => publicV4([b[i]!, b[i + 1]!, b[i + 2]!, b[i + 3]!]);
  if (b.slice(0, 15).every((x) => x === 0)) return false; // :: and ::1
  if (b.slice(0, 10).every((x) => x === 0) && b[10] === 0xff && b[11] === 0xff) return embedded(12); // IPv4-mapped
  if (b.slice(0, 12).every((x) => x === 0)) return false; // IPv4-compatible
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && b.slice(4, 12).every((x) => x === 0)) return embedded(12); // NAT64
  if (b[0] === 0x20 && b[1] === 0x02) return embedded(2); // 6to4
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return false; // documentation
  if ((b[0]! & 0xfe) === 0xfc) return false; // unique local
  if (b[0] === 0xfe && (b[1]! & 0xc0) === 0x80) return false; // link-local
  if (b[0] === 0xfe && (b[1]! & 0xc0) === 0xc0) return false; // site-local
  if (b[0] === 0xff) return false; // multicast
  return true;
}

const refuse = (reason: string) => Object.assign(new Error(reason), { refused: true });

async function lookupAll(host: string): Promise<string[]> {
  const rows = await dns.promises.lookup(host, { all: true, verbatim: true });
  return rows.map((r) => r.address);
}

async function assertPublicHost(url: URL, resolve: Resolve) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw refuse("Only http and https links are allowed.");
  if (url.username || url.password) throw refuse("Links with a password in them are not allowed.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = net.isIP(host) ? [host] : await resolve(host);
  if (addresses.length === 0) throw refuse("The address does not resolve.");
  if (!addresses.every(isPublicAddress)) throw refuse("That address is private, so it was not opened.");
}

/**
 * The connection uses the same lookup that checks the address, so the address that was checked
 * is the address that is used. A second DNS answer cannot swap in a private one (DNS rebinding).
 */
const guardedLookup: net.LookupFunction = (hostname, options, callback) => {
  lookupAll(hostname).then((addresses) => {
    if (addresses.length === 0 || !addresses.every(isPublicAddress)) return callback(refuse("That address is private, so it was not opened.") as NodeJS.ErrnoException, "", 4);
    const family = (a: string) => (net.isIP(a) === 6 ? 6 : 4);
    if (options.all) return (callback as unknown as (e: null, r: { address: string; family: number }[]) => void)(null, addresses.map((address) => ({ address, family: family(address) })));
    callback(null, addresses[0]!, family(addresses[0]!));
  }, (e) => callback(e, "", 4));
};

const send: Send = (url, method, signal) =>
  new Promise<Hop>((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(url, { method, lookup: guardedLookup, signal, headers: { "user-agent": "ProofworkLinkCheck/1.0", accept: "*/*" } }, (res) => {
      const hop = { status: res.statusCode ?? 0, location: typeof res.headers.location === "string" ? res.headers.location : undefined };
      res.destroy(); // headers are enough, the body is never read
      resolve(hop);
    });
    req.on("error", reject);
    req.end();
  });

/**
 * Whether a link opens, for the `verified` flag. http and https only, public addresses only,
 * at most 3 redirects with every hop checked again, 5 seconds in total. `deps` is for tests.
 */
export async function checkUrl(raw: string, deps: { resolve?: Resolve; send?: Send } = {}): Promise<UrlCheck> {
  const resolve = deps.resolve ?? lookupAll;
  const doSend = deps.send ?? send;
  const signal = AbortSignal.timeout(TOTAL_TIMEOUT_MS);
  try {
    let url = new URL(raw);
    for (let hops = 0; ; hops++) {
      await assertPublicHost(url, resolve);
      let hop: Hop;
      try {
        hop = await doSend(url, "HEAD", signal);
        if (hop.status >= 400) hop = await doSend(url, "GET", signal);
      } catch (e) {
        if ((e as { refused?: boolean }).refused || signal.aborted) throw e;
        hop = await doSend(url, "GET", signal);
      }
      if (hop.status >= 300 && hop.status < 400 && hop.location) {
        if (hops >= MAX_REDIRECTS) return { reachable: false, reason: "Too many redirects.", status: hop.status };
        url = new URL(hop.location, url);
        continue;
      }
      return hop.status >= 200 && hop.status < 400 ? { reachable: true, status: hop.status } : { reachable: false, reason: `The site answered ${hop.status}.`, status: hop.status };
    }
  } catch (e) {
    if (signal.aborted) return { reachable: false, reason: "The site took too long to answer." };
    if ((e as { refused?: boolean }).refused) return { reachable: false, reason: (e as Error).message };
    return { reachable: false, reason: "The link could not be reached." };
  }
}
