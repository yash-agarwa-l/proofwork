/**
 * SMTP recipient probe. The only commands this file can put on the wire are EHLO, MAIL FROM,
 * RCPT TO and QUIT. There is no code path that sends DATA, and nothing is upgraded to TLS.
 */
import net from "node:net";
import os from "node:os";

export type ProbeResult = "accepted" | "rejected" | "unknown";
export type Stage = "connect" | "banner" | "ehlo" | "mail" | "rcpt";

export interface ProbeOutcome {
  result: ProbeResult;
  stage: Stage;
  code?: number;
  enhanced?: string;
  /** The server refused at the banner, EHLO or MAIL FROM, so it says nothing about this address or any other. */
  refusedEarly: boolean;
  /** 4xx, a timeout or a dropped connection. Worth one retry. */
  retryable: boolean;
  reason: string;
  ms: number;
}

export interface Reply { code: number; lines: string[]; text: string }

// The whole command set. A new command would have to be added here, and DATA is not on the list.
type Command =
  | { name: "EHLO"; host: string }
  | { name: "MAIL"; from: string }
  | { name: "RCPT"; to: string }
  | { name: "QUIT" };

function render(c: Command): string {
  switch (c.name) {
    case "EHLO": return `EHLO ${c.host}\r\n`;
    case "MAIL": return `MAIL FROM:<${c.from}>\r\n`;
    case "RCPT": return `RCPT TO:<${c.to}>\r\n`;
    case "QUIT": return "QUIT\r\n";
  }
}

const ADDRESS = /^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const HOSTNAME = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
// Anything that could end a command or break out of the angle brackets.
const UNSAFE = /[\s\x00-\x1f\x7f<>]/;

/** True for a plain address with no whitespace, control characters or angle brackets. */
export const isSafeAddress = (a: string) => a.length <= 254 && !UNSAFE.test(a) && ADDRESS.test(a) && !a.includes("..");
const isSafeHost = (h: string) => !UNSAFE.test(h) && HOSTNAME.test(h);
/** The null sender is the empty string. */
const isSafeSender = (a: string) => a === "" || isSafeAddress(a);

export function defaultHelo(): string {
  const h = os.hostname();
  return isSafeHost(h) && h.includes(".") ? h : "localhost";
}

const ENHANCED = /^([245])\.(\d{1,3})\.(\d{1,3})\b/;
const NO_SUCH_USER = /no such (user|mailbox|recipient|address)|user unknown|unknown user|user not found|recipient not found|mailbox not found|does not exist|doesn['’]t exist|address rejected: user unknown/i;

/** Turns a reply to RCPT TO into a result. */
export function classifyRcpt(code: number, text: string): { result: ProbeResult; enhanced?: string; retryable: boolean; reason: string } {
  const enhanced = ENHANCED.exec(text.trim())?.[0];
  if (code === 250 || code === 251) return { result: "accepted", enhanced, retryable: false, reason: `accepted (${code})` };
  if (code >= 400 && code < 500) return { result: "unknown", enhanced, retryable: true, reason: `temporary refusal (${code})` };
  if (code >= 500 && code < 600) {
    // 5.7.x is a policy or blocklist refusal, common for home IPs. It says nothing about the mailbox.
    if (enhanced?.startsWith("5.7.")) return { result: "unknown", enhanced, retryable: false, reason: `policy refusal (${code} ${enhanced})` };
    // 5.1.7 and 5.1.8 complain about our sender address, not about the founder's.
    if (enhanced === "5.1.7" || enhanced === "5.1.8") return { result: "unknown", enhanced, retryable: false, reason: `sender refused (${code} ${enhanced})` };
    if (enhanced?.startsWith("5.1.") || NO_SUCH_USER.test(text)) return { result: "rejected", enhanced, retryable: false, reason: `no such recipient (${code}${enhanced ? ` ${enhanced}` : ""})` };
    return { result: "unknown", enhanced, retryable: false, reason: `refused without a clear reason (${code})` };
  }
  return { result: "unknown", enhanced, retryable: false, reason: `unexpected reply (${code})` };
}

class ProbeError extends Error {
  constructor(public kind: "timeout" | "connect" | "closed" | "protocol", message: string) { super(message); }
}

/** Reads replies from a socket: multi-line replies, and replies split over several packets. */
export class ReplyReader {
  private buf = "";
  private group: string[] = [];
  private done: Reply[] = [];
  private waiter: { resolve: (r: Reply) => void; reject: (e: Error) => void; timer: NodeJS.Timeout } | null = null;
  private failure: Error | null = null;

  push(chunk: string) {
    this.buf += chunk;
    if (this.buf.length > 65_536) return this.fail(new ProbeError("protocol", "reply too long"));
    let nl: number;
    while ((nl = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, nl).replace(/\r$/, "");
      this.buf = this.buf.slice(nl + 1);
      const m = /^(\d{3})([ -]?)(.*)$/.exec(line);
      if (!m) { this.group = []; return this.fail(new ProbeError("protocol", "not an SMTP reply")); }
      this.group.push(m[3] ?? "");
      if (m[2] !== "-") {
        const lines = this.group;
        this.group = [];
        this.done.push({ code: Number(m[1]), lines, text: lines.join(" ") });
      }
    }
    this.flush();
  }

  fail(e: Error) {
    this.failure ??= e;
    this.flush();
  }

  private flush() {
    const w = this.waiter;
    if (!w) return;
    const next = this.done.shift();
    if (next) { clearTimeout(w.timer); this.waiter = null; w.resolve(next); }
    else if (this.failure) { clearTimeout(w.timer); this.waiter = null; w.reject(this.failure); }
  }

  next(timeoutMs: number): Promise<Reply> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiter = null; reject(new ProbeError("timeout", "timed out waiting for a reply")); }, timeoutMs);
      this.waiter = { resolve, reject, timer };
      this.flush();
    });
  }
}

export interface ProbeOptions {
  host: string;
  address: string;
  port?: number;
  /** Envelope sender. Empty string is the null sender <>. */
  mailFrom?: string;
  helo?: string;
  /** Per step, and for the connection. */
  timeoutMs?: number;
}

/** One connection: banner, EHLO, MAIL FROM, RCPT TO, QUIT. */
export async function probeRcpt(opts: ProbeOptions): Promise<ProbeOutcome> {
  const started = Date.now();
  const { host, address } = opts;
  const mailFrom = opts.mailFrom ?? "";
  const helo = opts.helo ?? defaultHelo();
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const done = (o: Omit<ProbeOutcome, "ms">): ProbeOutcome => ({ ...o, ms: Date.now() - started });
  const failed = (stage: Stage, reason: string): ProbeOutcome =>
    done({ result: "unknown", stage, refusedEarly: false, retryable: false, reason });

  // Nothing unchecked reaches the socket.
  if (!isSafeAddress(address)) return failed("connect", "address is not safe to send");
  if (!isSafeSender(mailFrom)) return failed("connect", "sender is not safe to send");
  if (!isSafeHost(helo)) return failed("connect", "EHLO name is not safe to send");
  if (!isSafeHost(host)) return failed("connect", "MX host is not safe to connect to");

  const reader = new ReplyReader();
  const socket = net.createConnection({ host, port: opts.port ?? 25 });
  socket.setEncoding("latin1");
  socket.on("data", (d: string) => reader.push(d));
  socket.on("error", (e) => reader.fail(new ProbeError("connect", e.message)));
  socket.on("close", () => reader.fail(new ProbeError("closed", "connection closed")));
  const send = (c: Command) => socket.write(render(c), "latin1");

  let stage: Stage = "connect";
  try {
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new ProbeError("timeout", "connect timed out")), timeoutMs);
      socket.once("connect", () => { clearTimeout(t); resolve(); });
      socket.once("error", (e) => { clearTimeout(t); reject(new ProbeError("connect", e.message)); });
    });

    const early = (r: Reply, why: string): ProbeOutcome =>
      done({ result: "unknown", stage, code: r.code, enhanced: ENHANCED.exec(r.text.trim())?.[0], refusedEarly: r.code >= 500, retryable: r.code >= 400 && r.code < 500, reason: `${why} (${r.code})` });

    stage = "banner";
    const banner = await reader.next(timeoutMs);
    if (banner.code !== 220) return early(banner, "server refused at the banner");

    stage = "ehlo";
    send({ name: "EHLO", host: helo });
    const ehlo = await reader.next(timeoutMs);
    if (ehlo.code !== 250) return early(ehlo, "server refused EHLO");

    stage = "mail";
    send({ name: "MAIL", from: mailFrom });
    const mail = await reader.next(timeoutMs);
    if (mail.code < 200 || mail.code >= 300) return early(mail, "server refused MAIL FROM");

    stage = "rcpt";
    send({ name: "RCPT", to: address });
    const rcpt = await reader.next(timeoutMs);
    const c = classifyRcpt(rcpt.code, rcpt.text);
    send({ name: "QUIT" });
    await reader.next(2_000).catch(() => undefined);
    return done({ result: c.result, stage, code: rcpt.code, enhanced: c.enhanced, refusedEarly: false, retryable: c.retryable, reason: c.reason });
  } catch (e) {
    const kind = e instanceof ProbeError ? e.kind : "connect";
    return done({ result: "unknown", stage, refusedEarly: false, retryable: true, reason: `${kind}: ${e instanceof Error ? e.message : "failed"}` });
  } finally {
    socket.destroy();
  }
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Probes once, and once more after `retryDelayMs` if the answer was a 4xx, a timeout or a dropped connection. */
export async function probeWithRetry(opts: ProbeOptions, o: { retryDelayMs?: number; sleep?: (ms: number) => Promise<void>; probe?: typeof probeRcpt } = {}): Promise<ProbeOutcome & { attempts: number }> {
  const probe = o.probe ?? probeRcpt;
  const first = await probe(opts);
  if (!first.retryable) return { ...first, attempts: 1 };
  await (o.sleep ?? defaultSleep)(o.retryDelayMs ?? 60_000);
  const second = await probe(opts);
  return { ...second, ms: first.ms + second.ms, attempts: 2 };
}

export type CatchAll = boolean | null;

export const randomLocal = () => `zq8x-${Math.random().toString(36).slice(2, 12)}`;

/** accepted: true. rejected: false. Anything else, or a server that refused early: null. */
export async function detectCatchAll(host: string, domain: string, opts: Omit<ProbeOptions, "host" | "address"> & { retryDelayMs?: number; sleep?: (ms: number) => Promise<void>; probe?: typeof probeRcpt } = {}): Promise<{ catchAll: CatchAll; outcome: ProbeOutcome }> {
  const { retryDelayMs, sleep, probe, ...rest } = opts;
  const outcome = await probeWithRetry({ ...rest, host, address: `${randomLocal()}@${domain}` }, { retryDelayMs, sleep, probe });
  return { catchAll: outcome.refusedEarly ? null : outcome.result === "accepted" ? true : outcome.result === "rejected" ? false : null, outcome };
}

/** Connects and closes without sending anything. Tells whether outbound port 25 works from this machine. */
export function isPortReachable(host: string, port = 25, timeoutMs = 8_000): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.createConnection({ host, port });
    const end = (ok: boolean) => { s.destroy(); resolve(ok); };
    s.setTimeout(timeoutMs, () => end(false));
    s.once("connect", () => end(true));
    s.once("error", () => end(false));
  });
}
