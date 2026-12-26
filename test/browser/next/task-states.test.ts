// @module-tag ordinary
/**
 * The states of a factory on the page of a task and in the Tasks list, in a real browser over the
 * made-up server: the pill and its list by the keyboard and on a phone, what fits in a narrow page,
 * and the contrast of the words in both schemes. Pictures of each state go to
 * `test-output/ui-screenshots`. Every test ends by checking that no policy was violated.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, it } from "vitest";
import { contrast } from "../../../app/src/theme/contrast.js";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { expectRing, inEachScheme, settled } from "./support.js";

const { on } = servedShell();

const WIDE = { width: 1332, height: 900 };
const PHONE = { width: 390, height: 844 };

const at = (state: string, body: (page: Page) => Promise<void>) =>
  on(`/workbench/shell?state=${state}`, async (page) => {
    await page.setViewportSize(WIDE);
    await page.locator("main h1").waitFor();
    await settled(page);
    await body(page);
  });

/** The words of the states on the page: each with the nearest fill under it, and its colour. */
const WORDS = `(() => {
  const hex = (colour) => '#' + colour.match(/\\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
  const fill = (one) => {
    const { backgroundColor } = getComputedStyle(one);
    return /, 0\\)$/.test(backgroundColor) && one.parentElement ? fill(one.parentElement) : hex(backgroundColor);
  };
  const parts = '.ofs-states-pill-words, .ofs-state-line-name, .ofs-state-line-end, .ofs-state-marks-name, .ofs-path-group-name, .ofs-path-group-count, .ofs-why-row > span';
  return [...document.querySelectorAll(parts)]
    .filter((one) => one.textContent.trim() !== '')
    .map((one) => [one.className + ' ' + one.textContent, fill(one), hex(getComputedStyle(one).color)]);
})()`;

/** Pictures of what is drawn, in both schemes, in which its words are read at 4.5:1 or more. */
async function shoot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  await inEachScheme(page, async (scheme) => {
    await settled(page);
    await page.screenshot({
      path: join(SHOTS, `next-states-${name}-${scheme}.png`),
    });
    const words = await page.evaluate<[string, string, string][]>(WORDS);
    expect(words.length).toBeGreaterThan(0);
    for (const [what, fill, ink] of words)
      expect(
        contrast(fill, ink),
        `${what}: ${ink} on ${fill}`,
      ).toBeGreaterThanOrEqual(4.5);
  });
}

const isTooWide = (page: Page) =>
  page.evaluate<boolean>(
    "document.documentElement.scrollWidth > document.documentElement.clientWidth",
  );

it("the pill opens its list by the keyboard and closes it with Escape, the focus back on it; on a phone by a press", async () => {
  await at("task/states-waiting", async (page) => {
    const pill = page.getByRole("button", { name: "Tested · Waiting on you" });
    const list = page.getByRole("dialog", { name: "States" });
    // One step of the keyboard on and one back, so that the focus is there by the keyboard.
    await pill.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expectRing(pill, page);
    await page.keyboard.press("Enter");
    await list.waitFor();
    await shoot(page, "waiting-open-wide");
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "detached" });
    await expectRing(pill, page);

    await page.setViewportSize(PHONE);
    await settled(page);
    await pill.click();
    await list.waitFor();
    expect(await list.getByRole("listitem").count()).toBe(3);
    const box = await list.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(PHONE.width);
    await shoot(page, "waiting-open-phone");
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "detached" });
    expect(await pill.evaluate((one) => one.matches(":focus"))).toBe(true);
  });
});

it.each([
  "queued",
  "running",
  "failed-after",
  "reopened",
  "all",
  "long",
  "one",
  "six",
])(
  "%s: the page is no wider than the window, on a phone too",
  async (state) => {
    await at(`task/states-${state}`, async (page) => {
      const fold = page.getByRole("button", { name: "Round 1" });
      if ((await fold.count()) > 0) await fold.click();
      for (const [name, size] of [
        ["wide", WIDE],
        ["phone", PHONE],
      ] as const) {
        await page.setViewportSize(size);
        await settled(page);
        expect(await isTooWide(page)).toBe(false);
        await shoot(page, `${state}-${name}`);
      }
    });
  },
);

it("the Tasks list has the marks of every row in line, and fits a phone", async () => {
  await at("tasks/states", async (page) => {
    await shoot(page, "list-wide");
    const lefts = await page.evaluate<number[]>(
      "[...document.querySelectorAll('.ofs-state-marks-name')].map((one) => Math.round(one.getBoundingClientRect().x))",
    );
    expect(lefts.length).toBe(7);
    expect(new Set(lefts).size).toBe(1);
    await page.setViewportSize(PHONE);
    await settled(page);
    expect(await isTooWide(page)).toBe(false);
    await shoot(page, "list-phone");
  });
});

it("a card of the board holds the marks and the name of the state, also a long one", async () => {
  await at("tasks/board-states", async (page) => {
    await page.getByRole("switch", { name: "Show finished tasks" }).click();
    await shoot(page, "board-wide");
    const over = await page.evaluate<number>(
      "[...document.querySelectorAll('.ofs-board-card')].filter((one) => one.querySelector('.ofs-state-marks')?.getBoundingClientRect().right > one.getBoundingClientRect().right).length",
    );
    expect(
      await page.locator(".ofs-board-card .ofs-state-marks").count(),
    ).toBeGreaterThan(0);
    expect(over).toBe(0);
  });
});
