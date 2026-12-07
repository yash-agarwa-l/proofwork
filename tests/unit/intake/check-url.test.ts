import { describe, expect, it, vi } from "vitest";
import { checkUrl, isPublicAddress } from "@/lib/intake/check-url";

const publicResolve = async () => ["93.184.216.34"];

describe("isPublicAddress", () => {
  it.each([
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
    "224.0.0.1", "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:169.254.169.254", "64:ff9b::7f00:1", "2002:7f00:1::1", "not an ip",
  ])("refuses %s", (ip) => expect(isPublicAddress(ip)).toBe(false));
  it.each(["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])("allows %s", (ip) => expect(isPublicAddress(ip)).toBe(true));
});

describe("checkUrl", () => {
  it("refuses private and metadata addresses without sending anything", async () => {
    const send = vi.fn();
    for (const url of ["http://127.0.0.1/", "http://localhost/", "http://169.254.169.254/latest/meta-data", "http://[::1]/", "http://10.0.0.5:8080/", "http://2130706433/"]) {
      const r = await checkUrl(url, { send, resolve: async (h) => (h === "localhost" ? ["127.0.0.1"] : ["93.184.216.34"]) });
      expect(r.reachable, url).toBe(false);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses a host that resolves to a private address, even if another answer is public", async () => {
    const send = vi.fn();
    const r = await checkUrl("https://sneaky.example/", { send, resolve: async () => ["93.184.216.34", "10.0.0.1"] });
    expect(r.reachable).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it("allows only http and https", async () => {
    const send = vi.fn();
    for (const url of ["ftp://example.com/", "file:///etc/passwd", "javascript:alert(1)", "https://user:pw@example.com/"]) {
      expect((await checkUrl(url, { send, resolve: publicResolve })).reachable, url).toBe(false);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses a redirect to a private address", async () => {
    const send = vi.fn(async (url: URL) => (url.hostname === "good.example" ? { status: 302, location: "http://169.254.169.254/latest" } : { status: 200 }));
    const r = await checkUrl("https://good.example/start", { send, resolve: publicResolve });
    expect(r.reachable).toBe(false);
    expect(send.mock.calls.every(([u]) => (u as URL).hostname === "good.example")).toBe(true);
  });

  it("refuses a redirect whose host resolves to a private address", async () => {
    const resolve = async (h: string) => (h === "internal.example" ? ["192.168.0.9"] : ["93.184.216.34"]);
    const send = vi.fn(async (url: URL) => (url.hostname === "good.example" ? { status: 301, location: "https://internal.example/" } : { status: 200 }));
    expect((await checkUrl("https://good.example/", { send, resolve })).reachable).toBe(false);
  });

  it("follows up to 3 redirects and no more", async () => {
    const chain = (n: number) => vi.fn(async (url: URL) => {
      const i = Number(url.pathname.slice(1) || 0);
      return i < n ? { status: 302, location: `/${i + 1}` } : { status: 200 };
    });
    expect((await checkUrl("https://good.example/", { send: chain(3), resolve: publicResolve })).reachable).toBe(true);
    expect((await checkUrl("https://good.example/", { send: chain(4), resolve: publicResolve })).reachable).toBe(false);
  });

  it("tries HEAD, then GET when HEAD is refused", async () => {
    const send = vi.fn(async (_u: URL, method: string) => ({ status: method === "HEAD" ? 405 : 200 }));
    const r = await checkUrl("https://good.example/", { send, resolve: publicResolve });
    expect(r.reachable).toBe(true);
    expect(send.mock.calls.map((c) => c[1])).toEqual(["HEAD", "GET"]);
  });

  it("reports a missing page as unreachable", async () => {
    const r = await checkUrl("https://good.example/", { send: async () => ({ status: 404 }), resolve: publicResolve });
    expect(r).toMatchObject({ reachable: false, status: 404 });
  });

  it("gives up after 5 seconds", async () => {
    vi.useFakeTimers();
    const send = (_u: URL, _m: string, signal: AbortSignal) => new Promise<{ status: number }>((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
    const p = checkUrl("https://slow.example/", { send, resolve: publicResolve });
    await vi.advanceTimersByTimeAsync(5100);
    expect((await p).reachable).toBe(false);
    vi.useRealTimers();
  });
});
