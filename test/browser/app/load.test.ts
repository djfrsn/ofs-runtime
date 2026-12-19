/**
 * Load times of the new page in a real browser: the first view of the fixture home, and the
 * large case (a factory with 500 tasks, a task with 5,000 events) on a home of its own. Ported
 * from "load times and the large case in the browser" of `../ui.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { watchedPage, type Setup } from "../helpers.js";
import { expectClean, setupApp } from "./support.js";
import { WAIT, ownHome } from "./support-factory.js";

let s: Setup;

beforeAll(async () => {
  s = await setupApp();
  // In the old file this test ran late, on a warm server and browser; here it would be the first
  // page this browser loads. One load first, so the time measured is the page's, not the start's.
  const context = await s.browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${s.base}/#/`);
    await page.getByText("Ship this change to the storefront?").waitFor();
  } finally {
    await context.close();
  }
}, 120_000);
afterAll(async () => {
  await s?.close();
});

async function firstView(): Promise<void> {
  const w = await watchedPage(s);
  try {
    const start = Date.now();
    await w.page.goto(`${s.base}/#/`);
    await w.page.getByText("Ship this change to the storefront?").waitFor();
    const ms = Date.now() - start;
    console.log(`browser (new page): fixture overview shown in ${ms} ms`);
    expect(ms).toBeLessThan(1000);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function largeCase(): Promise<void> {
  const large = await ownHome(s, { large: true });
  const w = await watchedPage(large);
  try {
    const { page } = w;
    const rows = page.getByRole("table", { name: "Tasks" }).locator("tbody tr");
    // Task list: the first rows show at once, more load as the list scrolls.
    let start = Date.now();
    await page.goto(`${large.base}/#/tasks`);
    await rows.first().waitFor();
    const listMs = Date.now() - start;
    const firstRows = await rows.count();
    await rows.last().scrollIntoViewIfNeeded();
    await expect.poll(() => rows.count(), WAIT).toBeGreaterThan(firstRows);
    // The long task: the first events show at once, the rest render in chunks.
    const big = large.manifest.large?.bigTask;
    if (big === undefined) throw new Error("the large fixture has no big task");
    const events = page.locator('[data-slot="event"]');
    start = Date.now();
    await page.goto(`${large.base}/#/task/${big}`);
    await events.first().waitFor({ state: "attached" });
    const firstEventMs = Date.now() - start;
    await expect
      .poll(() => events.count(), { timeout: 30_000 })
      .toBeGreaterThanOrEqual(5000);
    const allMs = Date.now() - start;
    const nodes = await page.evaluate<number>(
      'document.getElementsByTagName("*").length',
    );
    // A filter chip still answers quickly with 5,000 events on the page.
    const chip = page.locator('button[data-kind="permission"]');
    expect(await chip.getAttribute("aria-pressed")).toBe("true");
    start = Date.now();
    await chip.click();
    await expect
      .poll(() => chip.getAttribute("aria-pressed"), WAIT)
      .toBe("false");
    const chipMs = Date.now() - start;
    console.log(
      `browser large (new page): task list first rows ${listMs} ms (${firstRows} rows, more on scroll); ` +
        `5,000-event task first event ${firstEventMs} ms, all rendered ${allMs} ms, ${nodes} DOM elements; filter chip ${chipMs} ms`,
    );
    expect(listMs).toBeLessThan(2000);
    expect(firstRows).toBeLessThan(512);
    expect(firstEventMs).toBeLessThan(2000);
    expect(chipMs).toBeLessThan(1000);
    await expectClean(w);
  } finally {
    await w.context.close();
    await large.close();
  }
}

describe("load times and the large case in the browser", () => {
  it("first view of the fixture home", firstView);
  it(
    "a factory with 500 tasks and a task with 5,000 events stay responsive",
    largeCase,
    180_000,
  );
});
