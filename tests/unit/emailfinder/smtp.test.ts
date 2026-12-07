import { readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { classifyRcpt, detectCatchAll, isSafeAddress, probeRcpt, probeWithRetry, ReplyReader } from "@/lib/emailfinder/smtp";

interface Script {
  banner?: string;
  ehlo?: string;
  mail?: string;
  rcpt?: (address: string, n: number) => string;
  /** Write each reply in small pieces with a pause between them. */
  split?: boolean;
  silent?: boolean;
}

const servers: net.Server[] = [];
afterEach(() => { servers.splice(0).forEach((s) => s.close()); });

/** A mock SMTP server on 127.0.0.1 that records every command line it receives. */
async function mock(script: Script = {}) {
  const commands: string[] = [];
  let connections = 0;
  let rcptCount = 0;
  const server = net.createServer((sock) => {
    connections++;
    const say = async (text: string) => {
      if (script.silent) return;
      if (!script.split) return void sock.write(text);
      for (let i = 0; i < text.length; i += 3) { sock.write(text.slice(i, i + 3)); await new Promise((r) => setTimeout(r, 2)); }
    };
    void say(script.banner ?? "220 mock ESMTP\r\n");
    let buf = "";
    sock.on("data", (d) => {
      buf += d.toString();
      let i: number;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        commands.push(line);
        if (/^EHLO /i.test(line)) void say(script.ehlo ?? "250-mock\r\n250-PIPELINING\r\n250 SIZE 1000\r\n");
        else if (/^MAIL FROM:/i.test(line)) void say(script.mail ?? "250 2.1.0 ok\r\n");
        else if (/^RCPT TO:/i.test(line)) void say((script.rcpt ?? (() => "250 2.1.5 ok\r\n"))(line.slice(9, -1), rcptCount++));
        else if (/^QUIT/i.test(line)) { sock.end("221 bye\r\n"); }
        else void say("502 5.5.2 command not recognized\r\n");
      }
    });
    sock.on("error", () => undefined);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  const port = (server.address() as net.AddressInfo).port;
  return { port, commands, connections: () => connections, opts: (address: string) => ({ host: "127.0.0.1", port, address, helo: "probe.test", timeoutMs: 1000 }) };
}

describe("RCPT probe against a mock server", () => {
  it("sends EHLO, MAIL FROM, RCPT TO and QUIT, and never DATA", async () => {
    const m = await mock();
    const r = await probeRcpt(m.opts("asha@x.test"));
    expect(r.result).toBe("accepted");
    expect(m.commands).toEqual(["EHLO probe.test", "MAIL FROM:<>", "RCPT TO:<asha@x.test>", "QUIT"]);
    expect(m.commands.some((c) => /^DATA/i.test(c))).toBe(false);
  });

  it("uses the given envelope sender", async () => {
    const m = await mock();
    await probeRcpt({ ...m.opts("asha@x.test"), mailFrom: "probe@sender.test" });
    expect(m.commands[1]).toBe("MAIL FROM:<probe@sender.test>");
  });

  it("treats 550 5.7.1 as unknown, not rejected", async () => {
    const m = await mock({ rcpt: () => "550 5.7.1 Service unavailable; client host blocked by policy\r\n" });
    const r = await probeRcpt(m.opts("asha@x.test"));
    expect(r.result).toBe("unknown");
    expect(r.enhanced).toBe("5.7.1");
    expect(r.retryable).toBe(false);
  });

  it("treats 550 5.1.1 as rejected", async () => {
    const m = await mock({ rcpt: () => "550 5.1.1 The email account that you tried to reach does not exist\r\n" });
    expect((await probeRcpt(m.opts("asha@x.test"))).result).toBe("rejected");
  });

  it("treats a clear no-such-user text as rejected, and other 5xx as unknown", async () => {
    expect(classifyRcpt(550, "No such user here").result).toBe("rejected");
    expect(classifyRcpt(550, "Recipient address rejected: User unknown in virtual mailbox table").result).toBe("rejected");
    expect(classifyRcpt(550, "Requested action not taken: mailbox unavailable").result).toBe("unknown");
    expect(classifyRcpt(554, "Rejected by blocklist").result).toBe("unknown");
    expect(classifyRcpt(550, "5.7.1 user unknown but blocked by policy").result).toBe("unknown");
    expect(classifyRcpt(251, "forwarded").result).toBe("accepted");
    expect(classifyRcpt(450, "4.2.1 mailbox busy")).toMatchObject({ result: "unknown", retryable: true });
  });

  it("reads multi-line replies and replies split across packets", async () => {
    const m = await mock({ split: true, ehlo: "250-one\r\n250-two\r\n250 three\r\n" });
    expect((await probeRcpt(m.opts("asha@x.test"))).result).toBe("accepted");
    const r = new ReplyReader();
    r.push("250-a\r\n25");
    r.push("0-b\r\n250 c\r\n");
    await expect(r.next(100)).resolves.toMatchObject({ code: 250, lines: ["a", "b", "c"] });
  });

  it.each([
    ["banner", { banner: "554 5.7.1 no service for you\r\n" }, 0],
    ["EHLO", { ehlo: "550 5.7.1 go away\r\n" }, 1],
    ["MAIL FROM", { mail: "550 5.7.1 sender refused\r\n" }, 2],
  ] as const)("a refusal at the %s makes the result unknown and stops there", async (_n, script, sent) => {
    const m = await mock(script);
    const r = await probeRcpt(m.opts("asha@x.test"));
    expect(r.result).toBe("unknown");
    expect(r.refusedEarly).toBe(true);
    expect(m.commands.filter((c) => /^RCPT/i.test(c))).toHaveLength(0);
    expect(m.commands.length).toBe(sent);
  });

  it("times out as unknown and retryable", async () => {
    const m = await mock({ silent: true });
    const r = await probeRcpt({ ...m.opts("asha@x.test"), timeoutMs: 150 });
    expect(r).toMatchObject({ result: "unknown", retryable: true });
    expect(r.reason).toContain("timeout");
  });

  it("returns unknown when nothing is listening", async () => {
    const m = await mock();
    servers.splice(0).forEach((s) => s.close());
    const r = await probeRcpt(m.opts("asha@x.test"));
    expect(r.result).toBe("unknown");
  });

  it.each(["a b@x.test", "a\r\nDATA@x.test", "a@x.test\r\nDATA", "<a>@x.test", "a@x.test>", "a\t@x.test", "a\u0000@x.test", "a@@x.test", "@x.test", "a@x..test", ""])("never sends %j", async (bad) => {
    const m = await mock();
    expect(isSafeAddress(bad)).toBe(false);
    const r = await probeRcpt(m.opts(bad));
    expect(r.result).toBe("unknown");
    expect(m.connections()).toBe(0);
  });

  it("refuses an unsafe sender or EHLO name before connecting", async () => {
    const m = await mock();
    await probeRcpt({ ...m.opts("asha@x.test"), mailFrom: "a>\r\nDATA" });
    await probeRcpt({ ...m.opts("asha@x.test"), helo: "bad host\r\nDATA" });
    expect(m.connections()).toBe(0);
  });

  it("retries a 4xx once after the delay, and then reports the second answer", async () => {
    const m = await mock({ rcpt: (_a, n) => (n === 0 ? "451 4.7.1 greylisted, try later\r\n" : "250 ok\r\n") });
    const slept: number[] = [];
    const r = await probeWithRetry(m.opts("asha@x.test"), { sleep: async (ms) => void slept.push(ms) });
    expect(slept).toEqual([60_000]);
    expect(r).toMatchObject({ result: "accepted", attempts: 2 });
  });

  it("retries only once", async () => {
    const m = await mock({ rcpt: () => "451 try later\r\n" });
    const slept: number[] = [];
    const r = await probeWithRetry(m.opts("asha@x.test"), { sleep: async (ms) => void slept.push(ms), retryDelayMs: 5 });
    expect(slept).toEqual([5]);
    expect(r).toMatchObject({ result: "unknown", attempts: 2 });
    expect(m.connections()).toBe(2);
  });

  it("does not retry a definite answer", async () => {
    const m = await mock({ rcpt: () => "550 5.1.1 no\r\n" });
    const r = await probeWithRetry(m.opts("asha@x.test"), { sleep: async () => { throw new Error("should not sleep"); } });
    expect(r.attempts).toBe(1);
  });
});

describe("catch-all detection", () => {
  const run = async (script: Script) => {
    const m = await mock(script);
    const out = await detectCatchAll("127.0.0.1", "x.test", { port: m.port, helo: "probe.test", timeoutMs: 500, retryDelayMs: 1, sleep: async () => undefined });
    return { ...out, m };
  };

  it("is true when a random address is accepted, and probes a zq8x- address", async () => {
    const { catchAll, m } = await run({});
    expect(catchAll).toBe(true);
    expect(m.commands[2]).toMatch(/^RCPT TO:<zq8x-[a-z0-9]+@x\.test>$/);
  });

  it("is false when a random address is rejected", async () => {
    expect((await run({ rcpt: () => "550 5.1.1 unknown\r\n" })).catchAll).toBe(false);
  });

  it("is null when the answer is inconclusive or the server refuses early", async () => {
    expect((await run({ rcpt: () => "550 5.7.1 policy\r\n" })).catchAll).toBeNull();
    expect((await run({ rcpt: () => "451 later\r\n" })).catchAll).toBeNull();
    expect((await run({ mail: "550 5.7.1 no\r\n" })).catchAll).toBeNull();
  });
});

describe("the probe source", () => {
  it("has no code path that can send DATA", () => {
    const src = readFileSync(path.join(process.cwd(), "lib/emailfinder/smtp.ts"), "utf8");
    expect(src).not.toMatch(/name:\s*"DATA"|"DATA\\r|`DATA|startTls|STARTTLS|tls\./);
    expect(src.match(/socket\.write/g)).toHaveLength(1);
  });
});
