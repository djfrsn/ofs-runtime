/**
 * How long the control room takes to show something in a real browser, over the large fixture home
 * (a factory with 500 tasks, a task with 5,000 events). What the server alone takes for that home is
 * in `test/ui/large.test.ts`. The bounds find a page that waits for all of it, not a slow machine.
 */
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectClean, setup, type Setup, watchedPage } from "../helpers.js";

const NO_MORE = async () => {};

let s: Setup;
beforeAll(async () => {
  s = await setup({ large: true });
  // One load first, so that what is measured is the page's time and not the browser's start.
  await opened("/", "main h1", NO_MORE);
}, 180_000);
afterAll(async () => {
  await s?.close();
});

/** Opens an address in a page of its own and gives the milliseconds until `part` is there. */
async function opened(
  address: string,
  part: string,
  body: (page: Page) => Promise<void>,
): Promise<number> {
  const w = await watchedPage(s);
  try {
    const start = Date.now();
    await w.page.goto(s.base + address);
    await w.page.locator(part).first().waitFor();
    const ms = Date.now() - start;
    await body(w.page);
    await expectClean(w);
    console.log(`browser: ${address} showed ${part} in ${ms} ms`);
    return ms;
  } finally {
    await w.context.close();
  }
}

/** The factory with 500 tasks, and its task with 5,000 events. */
function large() {
  const factory = s.manifest.factories.bulk?.id;
  const { bigTask, bulkTasks } = s.manifest.large ?? {};
  if (!factory || !bigTask || !bulkTasks)
    throw new Error("the home has no large factory");
  return { factory, bigTask, bulkTasks };
}

describe("load times in the browser", () => {
  it("shows the first view within a second", async () => {
    expect(await opened("/", "main h1", NO_MORE)).toBeLessThan(1000);
  });

  it("shows the first of 500 tasks within two seconds, and draws the rest as the list is scrolled", async () => {
    const { factory, bulkTasks } = large();
    const rows = ".ofs-long-link";
    const ms = await opened(`/${factory}/tasks`, rows, async (page) => {
      const all = page.locator(rows);
      expect(await all.count()).toBeLessThan(bulkTasks);
      const last = await all.last().innerText();
      await all.last().scrollIntoViewIfNeeded();
      await expect.poll(() => all.last().innerText()).not.toBe(last);
    });
    expect(ms).toBeLessThan(2000);
  });

  it("shows a task with 5,000 events within two seconds", async () => {
    const { factory, bigTask } = large();
    const ms = await opened(`/${factory}/tasks/${bigTask}`, "main h1", (page) =>
      page.getByText("Re-import the whole catalogue").first().waitFor(),
    );
    expect(ms).toBeLessThan(2000);
  });
});
