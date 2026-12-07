import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertSafeToSend, deliver, isValidAddress, MailError, setTransportForTests, SIMULATED_INBOX } from "@/lib/mail/send";

const sendMail = vi.fn(async (...args: unknown[]) => { void args; return {}; });
const base = { subject: "Advice about Ledgerly", text: "Hi Asha,\n\nHello.", candidate: { name: "Dev Mehta", email: "dev@example.com" } };

beforeEach(() => {
  sendMail.mockClear();
  setTransportForTests({ sendMail });
  vi.stubEnv("DEMO_MODE", "true");
  vi.stubEnv("SEND_ALLOWLIST", "me@mine.example");
  vi.stubEnv("MAIL_TRANSPORT", "gmail");
  vi.stubEnv("GMAIL_USER", "dev.sender@gmail.com");
  vi.stubEnv("GMAIL_APP_PASSWORD", "app-password-123");
});
afterEach(() => { vi.unstubAllEnvs(); setTransportForTests(null); });

describe("deliver in demo mode", () => {
  it("reroutes to the allowlist, prefixes the subject and names the intended recipient first", async () => {
    const d = await deliver({ ...base, intendedTo: "asha@ledgerly.example" });
    expect(sendMail).toHaveBeenCalledTimes(1);
    const m = sendMail.mock.calls[0]![0] as Record<string, string> & { text: string; from: string };
    expect(m.to).toBe("me@mine.example");
    expect(m.subject).toBe("[DEMO → asha@ledgerly.example] Advice about Ledgerly");
    expect(m.text.split("\n")[0]).toContain("asha@ledgerly.example");
    expect(m.from).toBe("Dev Mehta <dev.sender@gmail.com>");
    expect(m.replyTo).toBe("dev@example.com");
    expect(m.messageId).toBe(d.messageId);
    expect(d.messageId).toMatch(/^<[\w-]+@gmail\.com>$/);
    expect(d.message).toMatchObject({ to: "me@mine.example", intendedTo: "asha@ledgerly.example", subject: m.subject, text: m.text });
    expect(m).not.toHaveProperty("html");
    expect(m).not.toHaveProperty("cc");
    expect(m).not.toHaveProperty("bcc");
  });

  it("refuses an outside recipient when called directly, and never calls the transport", () => {
    expect(() => assertSafeToSend({ to: "asha@ledgerly.example" }, "gmail")).toThrow(MailError);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("refuses when the allowlist changes after the message was built", async () => {
    // The guard reads the environment again, so a stale allowlist cannot be used.
    vi.stubEnv("SEND_ALLOWLIST", "someone-else@mine.example");
    expect(() => assertSafeToSend({ to: "me@mine.example" }, "gmail")).toThrow(/allowlist/);
    await expect(deliver({ ...base, intendedTo: "asha@ledgerly.example" })).resolves.toBeTruthy();
    expect(sendMail.mock.calls[0]![0]).toMatchObject({ to: "someone-else@mine.example" });
  });

  it("matches the allowlist case-insensitively", () => {
    vi.stubEnv("SEND_ALLOWLIST", "Me@Mine.Example");
    expect(() => assertSafeToSend({ to: "me@mine.example" }, "gmail")).not.toThrow();
  });

  it("strips line breaks from the subject and the candidate's name", async () => {
    await deliver({
      ...base, intendedTo: "asha@ledgerly.example", subject: "Hi\r\nBcc: evil@bad.example\nX: y",
      candidate: { name: "Dev\r\nBcc: evil@bad.example <x@y.z>", email: "dev@example.com" },
    });
    const m = sendMail.mock.calls[0]![0] as Record<string, string> & { text: string; from: string };
    for (const v of [m.subject, m.from, m.to, m.replyTo ?? ""]) expect(v).not.toMatch(/[\r\n]/);
    expect(m.from).not.toContain("<x@y.z>");
    expect(m.from.match(/</g)).toHaveLength(1);
    expect(m.to).toBe("me@mine.example");
  });

  it("drops an invalid reply-to", async () => {
    await deliver({ ...base, intendedTo: "asha@ledgerly.example", candidate: { name: "Dev", email: "dev@x.com\r\nBcc: a@b.co" } });
    expect(sendMail.mock.calls[0]![0]).toMatchObject({ replyTo: undefined });
  });

  it("rejects addresses with whitespace, control characters, commas, semicolons or angle brackets", () => {
    for (const bad of ["a b@x.com", "a@x.com,b@y.com", "a@x.com;b@y.com", "<a@x.com>", "a@x.com\n", "a\u0000@x.com", "a@x", "", "a@@x.com", "Name <a@x.com>"]) {
      expect(isValidAddress(bad), bad).toBe(false);
    }
    expect(isValidAddress("first.last+tag@sub.example.co.in")).toBe(true);
  });

  it("refuses a founder address that is not valid, without calling the transport", async () => {
    await expect(deliver({ ...base, intendedTo: "a@x.com, b@y.com" })).rejects.toThrow(MailError);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("does not leak the address or password when the transport fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    sendMail.mockRejectedValueOnce(Object.assign(new Error("550 asha@ledgerly.example rejected, pass app-password-123"), { code: "EENVELOPE" }));
    const err = await deliver({ ...base, intendedTo: "asha@ledgerly.example" }).catch((e) => e);
    expect(err).toBeInstanceOf(MailError);
    expect(err.message).not.toMatch(/ledgerly|app-password/);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/ledgerly|app-password/);
    log.mockRestore();
  });
});

describe("simulated transport", () => {
  beforeEach(() => vi.stubEnv("MAIL_TRANSPORT", "simulated"));

  it("returns the exact message and never calls a transport", async () => {
    const d = await deliver({ ...base, intendedTo: "asha@ledgerly.example" });
    expect(d.via).toBe("simulated");
    expect(sendMail).not.toHaveBeenCalled();
    expect(d.message.to).toBe("me@mine.example");
    expect(d.message.subject).toBe("[DEMO → asha@ledgerly.example] Advice about Ledgerly");
  });

  it("works with no allowlist, using a placeholder that cannot be delivered", async () => {
    vi.stubEnv("SEND_ALLOWLIST", "");
    const d = await deliver({ ...base, intendedTo: "asha@ledgerly.example" });
    expect(d.message.to).toBe(SIMULATED_INBOX);
  });

  it("shows no address found when the founder has none", async () => {
    const d = await deliver({ ...base, intendedTo: null });
    expect(d.message.intendedTo).toBe("no address found");
    expect(d.message.subject).toContain("[DEMO → no address found]");
  });

  it("never allows a missing address with a real transport", async () => {
    vi.stubEnv("MAIL_TRANSPORT", "gmail");
    await expect(deliver({ ...base, intendedTo: null })).rejects.toThrow(MailError);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("forceSimulated overrides the gmail transport", async () => {
    vi.stubEnv("MAIL_TRANSPORT", "gmail");
    const d = await deliver({ ...base, intendedTo: "asha@ledgerly.example" }, { forceSimulated: true });
    expect(d.via).toBe("simulated");
    expect(sendMail).not.toHaveBeenCalled();
  });
});
