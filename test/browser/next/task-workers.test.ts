// @module-tag ordinary
/**
 * A visit in which three workers ran, in a real browser over the real server: the conversation of
 * each under its own line, where a reload and another tab find it again, and one for each on the
 * stage's page. Pictures go to `test-output/ui-screenshots`. What each line opens and the address
 * says: `app/src/pages/task/visit-workers.test.tsx`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { beforeAll, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { appendWorkers } from "../../ui/several-workers.js";
import { taskId } from "./fixture.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const { on, served, factory } = servedShell();
let address: string;

beforeAll(() => {
  const task = taskId(served(), "running");
  appendWorkers(served().home, served().env, task);
  address = `/${factory("storefront")}/tasks/${task}`;
});

const WIDTHS = [1440, 1024];
const FIRST = /^Reviewer ?: conversation of Review, 2 turns$/;
const SECOND = /^Reviewer 2 ?: conversation of Review, 1 turn$/;
const FAILED = /^Docs ?: conversation of Review, 1 turn$/;

const line = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name });
/** What the open conversations say, from the top of the page down. */
const talks = (page: Page) =>
  page.locator(".ofs-talk-area .ofs-talk-entries").allTextContents();
const BY_FIRST = /Done by reviewer:a\..*Done by reviewer:a\./;
const BY_SECOND = /Done by reviewer:b\./;

async function shoot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await inEachScheme(page, async (scheme) => {
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, `next-task-workers-${name}-${width}-${scheme}.png`),
      });
    });
  }
}

it("opens each worker's conversation under its line, where a reload and another tab find it (AC1, AC2, AC3)", async () => {
  await on(address, async (page) => {
    await line(page, "3 workers").click();
    await settled(page);
    await shoot(page, "lines");
    await line(page, SECOND).click();
    await expect
      .poll(() => talks(page))
      .toEqual([expect.stringMatching(BY_SECOND)]);
    await line(page, FIRST).click();
    const both = [
      expect.stringMatching(BY_FIRST),
      expect.stringMatching(BY_SECOND),
    ];
    await expect.poll(() => talks(page)).toEqual(both);
    expect((await talks(page))[0]).not.toMatch(BY_SECOND);
    expect((await talks(page))[1]).not.toMatch(BY_FIRST);
    await shoot(page, "two");
    await page.reload();
    await expect.poll(() => talks(page)).toEqual(both);
    expect(await line(page, SECOND).getAttribute("aria-expanded")).toBe("true");
    const tab = await page.context().newPage();
    await tab.goto(page.url());
    await expect.poll(() => talks(tab)).toEqual(both);
    await tab.close();
    await line(page, FIRST).click();
    await line(page, SECOND).click();
    await line(page, FAILED).click();
    await expect
      .poll(() => talks(page))
      .toEqual(["Nothing was kept of this turn: it did not complete."]);
    await shoot(page, "failed");
  });
});

it("has a conversation for each worker on the stage's page (AC5)", async () => {
  await on(address, async (page) => {
    await page.getByRole("link", { name: "Open stage, Review" }).click();
    const rows = line(page, /^Conversation of/);
    await expect.poll(() => rows.count()).toBe(3);
    await rows.nth(1).click();
    await expect
      .poll(() => talks(page))
      .toEqual([expect.stringMatching(BY_SECOND)]);
    await shoot(page, "stage");
  });
});
