import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { CV_LINES, makePdf } from "../fixtures/cv/make";

// Written from the plan and the pages that exist. The review screen (/review/[id]) is matched
// by role and name, so a few names below are the likely ones and may need adjusting once it lands.

const NORMAL_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const PAGES = ["/", "/onboarding", "/matches", "/outreach", "/data", "/costs"];

const state: { ctx?: BrowserContext; page?: Page; draftId?: string; proofUrl?: string } = {};
const page = () => state.page!;

async function noHorizontalScroll(p: Page, path: string) {
  await p.goto(path);
  await p.waitForLoadState("networkidle");
  const [scroll, client] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(scroll, `${path} scrolls sideways (${scroll} > ${client})`).toBeLessThanOrEqual(client);
}

test.describe.serial("full flow", () => {
  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    state.ctx = await browser.newContext({ userAgent: NORMAL_UA });
    state.page = await state.ctx.newPage();
  });
  test.afterAll(async () => { await state.ctx?.close(); });

  test("onboarding with an invented CV", async () => {
    await page().goto("/");
    await page().getByRole("button", { name: "Start with my CV" }).click();
    await expect(page()).toHaveURL(/\/onboarding/);
    await page().getByLabel("CV file").setInputFiles({ name: "riya-verma-cv.pdf", mimeType: "application/pdf", buffer: makePdf(CV_LINES) });
    await expect(page().getByText(/Found \d+ new facts?/)).toBeVisible({ timeout: 30_000 });
  });

  test("confirm facts", async () => {
    await page().getByRole("button", { name: /^Confirm all/ }).click();
    await expect(page().getByRole("button", { name: /^Confirm all/ })).toHaveCount(0);
    await expect(page().getByText("Confirmed").first()).toBeVisible();
    await expect(page().getByText("Check", { exact: true })).toHaveCount(0);
  });

  test("matches list has at least 5 founders, each with reasons", async () => {
    await page().getByRole("link", { name: "See my matches" }).click();
    await expect(page()).toHaveURL(/\/matches/);
    const cards = page().locator("ol > li");
    expect(await cards.count(), "needs at least 5 startups in the database").toBeGreaterThanOrEqual(5);
    for (const i of [0, 1, 2, 3, 4]) {
      await expect(cards.nth(i).getByRole("heading", { level: 2 })).toBeVisible();
      await expect(cards.nth(i).locator("summary").first(), `match ${i + 1} has no reason`).toBeVisible();
    }
  });

  test("open a founder and write an email", async () => {
    await page().locator("ol > li").first().getByRole("heading", { level: 2 }).getByRole("link").click();
    await expect(page()).toHaveURL(/\/founders\//);
    await page().getByRole("radio", { name: /Ask for advice/ }).check();
    await page().getByRole("button", { name: "Write an email" }).click();
    await page().waitForURL(/\/review\/[0-9a-f-]{36}/, { timeout: 30_000 });
    state.draftId = /\/review\/([0-9a-f-]{36})/.exec(page().url())![1];
  });

  test("no sentence is flagged", async () => {
    const res = await page().request.get(`/api/outreach/${state.draftId}`);
    expect(res.status()).toBe(200);
    const draft = await res.json();
    expect(draft.provider).toBe("template");
    expect(draft.grounding, JSON.stringify(draft.grounding)).toEqual([]);
    expect(draft.lint.errors).toEqual([]);
    expect(draft.sentences.length).toBeGreaterThanOrEqual(3);
  });

  test("send in demo mode and see it as sent on the board", async () => {
    await page().getByRole("button", { name: /^send/i }).first().click();
    // Some designs ask to confirm; click it when it shows.
    const confirm = page().getByRole("dialog").getByRole("button", { name: /send/i });
    if (await confirm.isVisible({ timeout: 2000 }).catch(() => false)) await confirm.click();
    await expect(page().getByText(/demo|simulated|sent/i).first()).toBeVisible({ timeout: 20_000 });

    await page().goto("/outreach");
    await expect(page().getByLabel("Status")).toHaveValue("sent");
    const href = await page().getByRole("link", { name: "Preview page" }).getAttribute("href");
    state.proofUrl = new URL(href!, page().url()).pathname;
  });

  test("a plain HTTP request to the proof page is not a view", async ({ request }) => {
    const res = await request.get(state.proofUrl!, { headers: { "user-agent": "curl/8.7.1" } });
    expect(res.status()).toBe(200);
    await page().goto("/outreach");
    await expect(page().getByLabel("Status")).toHaveValue("sent");
    await expect(page().getByText("0 views")).toBeVisible();
  });

  test("opening the proof page for 5 s moves the board to viewed", async ({ browser }) => {
    const visitor = await browser.newContext({ userAgent: NORMAL_UA }); // no cookies: a different person
    const p = await visitor.newPage();
    await p.goto(state.proofUrl!);
    await expect(p.getByRole("heading", { level: 1 })).toBeVisible();
    await p.waitForTimeout(5000);
    await visitor.close();
    await expect(async () => {
      await page().goto("/outreach");
      await expect(page().getByLabel("Status")).toHaveValue("viewed", { timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await expect(page().getByText("1 view", { exact: true })).toBeVisible();
  });

  test("review page has no horizontal scroll at 375 px", async () => {
    await page().setViewportSize({ width: 375, height: 800 });
    await noHorizontalScroll(page(), `/review/${state.draftId}`);
    await page().setViewportSize({ width: 1280, height: 720 });
  });

  test("another visitor gets 404 for this draft", async ({ browser }) => {
    const other = await browser.newContext({ userAgent: NORMAL_UA });
    const p = await other.newPage();
    await p.goto("/"); // no profile: the request must still be refused
    await p.getByRole("button", { name: "Try the sample profile" }).click();
    await expect(p).toHaveURL(/\/matches/);
    expect((await p.request.get(`/api/outreach/${state.draftId}`)).status()).toBe(404);
    expect((await p.request.patch(`/api/outreach/${state.draftId}/status`, { data: { notes: "x" } })).status()).toBe(404);
    expect((await p.request.post(`/api/outreach/${state.draftId}/send`)).status()).toBe(404);
    const review = await p.goto(`/review/${state.draftId}`);
    expect(review?.status()).toBe(404);
    await other.close();
  });
});

test("main pages do not scroll sideways at 375 px", async ({ browser }) => {
  const ctx = await browser.newContext({ userAgent: NORMAL_UA, viewport: { width: 375, height: 800 } });
  const p = await ctx.newPage();
  await p.goto("/");
  await p.getByRole("button", { name: "Try the sample profile" }).click();
  await expect(p).toHaveURL(/\/matches/);
  const paths = [...PAGES];
  if (state.proofUrl) paths.push(state.proofUrl);
  for (const path of paths) await noHorizontalScroll(p, path);
  await ctx.close();
});
