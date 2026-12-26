// @module-tag ordinary
// @walks words
/**
 * The line under a task's title in a real browser, over the made-up server
 * (`/workbench/shell?state=task/<id>`): the state with its time, who started the task and its
 * ticket, in light, in dark and in a narrow window, where nothing is cut off. How it was started
 * is said on hover and on focus. Every test ends by checking that the policy was not violated and
 * that every request was a GET (`shell-support.ts`).
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const { on } = servedShell();

const LINE = ".ofs-record-page-marks";

const opened = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 900 });
  await page.locator(LINE).waitFor();
  await settled(page);
};

/** The parts of the line whose words do not fit in them, or that pass the window. */
const cut = (page: Page) =>
  page.evaluate<string[]>(
    `[...document.querySelectorAll('${LINE}, ${LINE} *')].filter((e) => !e.closest('.kit-spoken') && (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' || e.getBoundingClientRect().right > innerWidth)).map((e) => e.className + ' ' + e.textContent)`,
  );

it.each([
  ["running", /^Running for 1h 2m/],
  ["waiting", /^Waiting on you for 12m/],
  ["complete", /^Completed 4m ago/],
  ["failed", /^Failed 9m ago/],
  ["cancelled", /^Cancelled 20m ago/],
  ["finished-by-hand", /^Finished by hand 2m ago/],
  ["long-names", /./],
])(
  "%s: the line is whole in a wide and in a narrow window",
  async (state, words) => {
    await on(`/workbench/shell?state=task/${state}`, (page) =>
      inEachScheme(page, async (scheme) => {
        for (const width of [1332, 390, 320]) {
          await opened(page, width);
          expect(await page.locator(LINE).innerText()).toMatch(words);
          expect(await cut(page), `${width}`).toEqual([]);
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(SHOTS, `next-task-head-${state}-${width}-${scheme}.png`),
          });
        }
      }),
    );
  },
);

it("the time of a task that runs goes on by itself", async () => {
  await on("/workbench/shell?state=task/first-turn", async (page) => {
    await page.clock.install();
    await page.reload();
    await opened(page, 1332);
    const line = page.locator(LINE);
    expect(await line.innerText()).toMatch(/^Running for 3m/);
    await page.clock.runFor(61_000);
    await expect.poll(() => line.innerText()).toMatch(/^Running for 4m/);
  });
});

it("hover and focus on the chip say how the task was started, and leaving it hides that", async () => {
  await on("/workbench/shell?state=task/complete", async (page) => {
    await opened(page, 390);
    const chip = page.locator(".ofs-starter");
    const tip = page.locator(`${LINE} [role=tooltip]`);
    expect(await chip.innerText()).toBe("Agent");
    await chip.hover();
    await expect
      .poll(() => tip.allInnerTexts())
      .toEqual(["Started by agent · Terminal"]);
    await page.mouse.move(0, 0);
    await expect.poll(() => tip.count()).toBe(0);
    await page.locator("main h1").click();
    for (let at = 0; at < 8; at++) {
      await page.keyboard.press("Tab");
      if ((await page.locator(".ofs-starter:focus").count()) > 0) break;
    }
    await expect
      .poll(() => tip.allInnerTexts())
      .toEqual(["Started by agent · Terminal"]);
    await page.keyboard.press("Tab");
    await expect.poll(() => tip.count()).toBe(0);
  });
});
