/**
 * How long the control room takes to show something in a real browser, over the large fixture home
 * (a factory with 500 tasks, a task with 5,000 events). What the server alone takes for that home is
 * in `test/ui/large.test.ts`. The bounds find a page that waits for all of it, not a slow machine.
 *
 * Every time is taken at a part that only an answer of the reading API draws. The page's heading is
 * no such part: the frame draws it while the page's code is still loading.
 */
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { expectClean, setup, type Setup, watchedPage } from "../helpers.js";
import { openGate } from "./load-support.js";

const NO_MORE = async () => {};

/**
 * How often a page is looked at for the part. Playwright's own `waitFor` looks after 270 ms and
 * then only after 770 and 1,270, so a part that came at 280 was measured half a second late.
 */
const LOOK = { interval: 20, timeout: 30_000 };

/** The question of the gate a task of the fixture waits at: the Inbox of the first view has it. */
const FIRST_VIEW = 'main :text("Ship this change to the storefront?")';
/** What the gate of the task with 5,000 events asks. */
const QUESTION = "Publish the imported catalogue?";

let s: Setup;
beforeAll(async () => {
  s = await setup({ large: true });
  openGate(s, large().bigTask, QUESTION);
  // One load first, so that what is measured is the page's time and not the browser's start.
  await opened("/", FIRST_VIEW, NO_MORE);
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
    const first = w.page.locator(part).first();
    await vi.waitFor(async () => {
      if (!(await first.isVisible()))
        throw new Error(`no ${part} at ${address}`);
    }, LOOK);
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
    expect(await opened("/", FIRST_VIEW, NO_MORE)).toBeLessThan(1000);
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

  it("shows the gate of a task with 5,000 events, and the first of its events, each within two seconds", async () => {
    const { factory, bigTask } = large();
    const task = `/${factory}/tasks/${bigTask}`;
    // The task's own page has its gate; the page of its stage lists its events.
    const gate = `main .ofs-question h2:text("${QUESTION}")`;
    const gateMs = await opened(task, gate, NO_MORE);
    const events = `${task}?stage=1&events=all`;
    const eventMs = await opened(events, ".ofs-activity-row", NO_MORE);
    expect(gateMs).toBeLessThan(2000);
    expect(eventMs).toBeLessThan(2000);
  });
});
