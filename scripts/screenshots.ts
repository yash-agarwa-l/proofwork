/**
 * Full-page screenshots of every page at 390 px and 1440 px, with the sample profile.
 *   BASE=http://localhost:3000 pnpm exec tsx scripts/screenshots.ts after
 * It sends one email, so only run it where sends are simulated.
 */
import { mkdirSync } from "node:fs";
import { chromium, type Browser } from "@playwright/test";

const BASE = process.env.BASE ?? "http://localhost:3000";
const out = process.env.OUT ?? `screenshots/${process.argv[2] ?? "after"}`;
/** Optional second argument: page names to take, such as "review,review-flagged". */
const only = process.argv[3]?.split(",");
const WIDTHS = [390, 1440];

async function prepare(browser: Browser) {
  const ctx = await browser.newContext({ baseURL: BASE });
  const post = async (path: string, data: unknown = {}) => {
    const r = await ctx.request.post(path, { data });
    if (!r.ok()) throw new Error(`${path}: ${r.status()} ${await r.text()}`);
    return r.json();
  };
  await post("/api/session", { from: "sample" });
  const { matches } = await (await ctx.request.get("/api/matches")).json();
  const ids = [...new Map(matches.map((m: { startupId: string; founderId: string }) => [m.startupId, m.founderId])).values()] as string[];
  const draft = await post("/api/outreach/compose", { founderId: ids[0], mode: "advice" });
  const flagged = await post("/api/outreach/compose", { founderId: ids[1], mode: "apply" });
  const sentences = flagged.sentences.map((s: { text: string; kind: string; factIds: string[] }, i: number) => (i === 1 ? { text: "Congratulations on your Series B.", kind: s.kind } : s));
  await ctx.request.patch(`/api/outreach/${flagged.id}`, { data: { sentences } });
  const sent = await post("/api/outreach/compose", { founderId: ids[2], mode: "advice" });
  const r = await post(`/api/outreach/${sent.id}/send`, { confirmRisk: true });
  if (r.sentVia !== "simulated") throw new Error("This site really sends email. Use a local one.");
  await ctx.request.patch(`/api/outreach/${sent.id}/status`, { data: { status: "replied" } });
  const state = await ctx.storageState();
  await ctx.close();
  return { state, founder: ids[0]!, draft, flagged, sent: r };
}

async function main() {
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  const p = await prepare(browser);
  const pages: [string, string][] = [
    ["landing", "/"], ["onboarding", "/onboarding"], ["matches", "/matches"], ["founder", `/founders/${p.founder}`], ["contacts", "/contacts"],
    ["review-list", "/review"], ["review", `/review/${p.draft.id}`], ["review-flagged", `/review/${p.flagged.id}`], ["review-sent", `/review/${p.sent.id}`],
    ["outreach", "/outreach"], ["outreach-detail", `/outreach/${p.sent.id}`], ["prep", `/outreach/${p.sent.id}/prep`], ["proof-page", `/p/${p.draft.proofSlug}?preview=1`],
    ["startups", "/data"], ["emails", "/data/emails"], ["costs", "/costs"], ["settings", "/settings"],
  ];
  for (const width of WIDTHS) {
    const ctx = await browser.newContext({ baseURL: BASE, storageState: p.state, viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    for (const [name, path] of pages.filter(([n]) => !only || only.includes(n))) {
      const res = await page.goto(path, { waitUntil: "networkidle" });
      const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      await page.addStyleTag({ content: "nextjs-portal{display:none}" });
      await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: (await page.evaluate(() => document.body.scrollHeight)) < 6000 });
      console.log(`${name} ${width}: ${res?.status()}${scroll! > client! ? `  SCROLLS SIDEWAYS (${scroll} > ${client})` : ""}`);
    }
    await ctx.close();
  }
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
