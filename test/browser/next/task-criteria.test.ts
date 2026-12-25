/**
 * The acceptance criteria on the page of a task, in a real browser: each state over the made-up
 * server in light and in dark, where axe finds nothing; that a line of what happened opens to the
 * list in place and moves nothing over it; and the Evidence view's card at the design's sizes.
 * Every test ends by checking that the policy was not violated and that every request was a GET
 * (`shell-support.ts`).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { pointsOf } from "./arrow-support.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["criteria-proposed", /Proposed 3 acceptance criteria/],
  ["criteria-in-force", /Approved 3 acceptance criteria at gate criteria/],
  [
    "criteria-reviewed",
    /Criteria changed at gate ship: added 1, changed 1, removed 1/,
  ],
  ["criteria-met", /Started with 3 acceptance criteria/],
  ["evidence", /Acceptance criteria\s+2 of 3 met/],
  [
    "evidence-proposed",
    /3 proposed, not in force until gate criteria is answered/,
  ],
  ["evidence-none", /This task has no acceptance criteria\./],
  [
    "evidence-no-proposal",
    /No criteria could be proposed: the worker returned no list/,
  ],
  ["evidence-long", /Acceptance criteria\s+1 of 2 met/],
];

async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

type Box = Record<"x" | "y" | "width" | "height", number>;

const boxOf = (page: Page, selector: string, at = 0) =>
  page.evaluate<Box>(
    `(() => { const { x, y, width, height } = document.querySelectorAll('${selector}')[${at}].getBoundingClientRect(); return { x, y, width, height }; })()`,
  );

describe("the criteria of a task", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(STATES)(
      `%s (${colorScheme}): it says so, axe finds nothing, and nothing is wider than it is seen`,
      async (state, words) => {
        await on(
          `/workbench/shell?state=task/${state}`,
          async (page) => {
            await page.setViewportSize({ width: 1332, height: 1900 });
            await expect
              .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
              .toMatch(words);
            await settled(page);
            // In what happened, every line of the criteria is opened, so the list is checked too.
            for (const line of await page
              .locator(".ofs-acceptance-opener > button")
              .all())
              await line.click();
            await settled(page);
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `next-task-${state}-${colorScheme}.png`),
            });
            expect(await axeFinds(page)).toEqual([]);
            const wider = await page.evaluate<number[]>(
              "[document.documentElement, ...document.querySelectorAll('main, .ofs-record-page, .ofs-stages, .ofs-acceptance')].map((e) => e.scrollWidth - e.clientWidth)",
            );
            expect(wider.filter((width) => width > 0)).toEqual([]);
            expect(await page.locator("main").innerText()).not.toMatch(
              /\b(?<!has )runs?\b(?! again)/,
            );
          },
          { colorScheme },
        );
      },
    );

  it("a line of what happened opens to the list in place, and closes again: nothing over it moves", async () => {
    await on("/workbench/shell?state=task/criteria-in-force", async (page) => {
      await page.setViewportSize({ width: 1332, height: 1900 });
      const line = page.locator(".ofs-acceptance-opener > button").last();
      await line.waitFor();
      await settled(page);
      const before = await boxOf(page, ".ofs-acceptance-opener > button", 1);
      const stage = await boxOf(page, ".ofs-stage-row");
      expect(await page.locator(".ofs-acceptance").count()).toBe(0);
      const arrow = line.locator(".kit-icon").last();
      expect(await pointsOf(arrow)).toBe("right");
      await line.click();
      // It comes with a movement of its own, and is the whole list at its end.
      const card = page.locator(".ofs-acceptance");
      await card.waitFor();
      expect(
        await page.evaluate(
          "getComputedStyle(document.querySelector('.ofs-acceptance-opened')).animationName",
        ),
      ).toBe("ofs-acceptance-in");
      await settled(page);
      expect(await line.getAttribute("aria-expanded")).toBe("true");
      expect(await pointsOf(arrow)).toBe("down");
      expect(await card.locator(".ofs-acceptance-row").count()).toBe(3);
      await expect
        .poll(() => card.innerText())
        .toMatch(/approved at gate criteria by sam/);
      expect(await boxOf(page, ".ofs-acceptance-opener > button", 1)).toEqual(
        before,
      );
      expect(await boxOf(page, ".ofs-stage-row")).toEqual(stage);
      // The way from the list to the Evidence view of the same task.
      expect(await card.locator("a").first().getAttribute("href")).toMatch(
        /\/tasks\/t-crit2\?view=evidence$/,
      );
      await line.click();
      await expect.poll(() => card.count()).toBe(0);
      expect(await line.getAttribute("aria-expanded")).toBe("false");
      await settled(page);
      expect(await pointsOf(arrow)).toBe("right");
    });
  });

  it("the Evidence tab is reached from the timeline, and the card has the design's sizes", async () => {
    await on("/workbench/shell?state=task/criteria-reviewed", async (page) => {
      await page.setViewportSize({ width: 1332, height: 1900 });
      await page.getByRole("tab", { name: "Evidence" }).click();
      const card = page.locator(".ofs-acceptance");
      await card.waitFor();
      await settled(page);
      // As the board: the mark 16 from the card's edge, the words 42, and each a row of its own.
      const box = await boxOf(page, ".ofs-acceptance");
      const mark = await boxOf(page, ".ofs-acceptance-row > .kit-icon");
      const text = await boxOf(page, ".ofs-acceptance-text");
      expect(Math.round(mark.x - box.x)).toBe(17);
      expect(mark.width).toBe(16);
      expect(Math.round(text.x - box.x)).toBe(43);
      expect(await card.locator(".ofs-acceptance-row").count()).toBe(4);
      expect(await card.locator('[data-mark="removed"]').innerText()).toMatch(
        /AC3[\s\S]*Removed at gate ship by sam/,
      );
      await page.getByRole("tab", { name: "Timeline" }).click();
      await expect.poll(() => card.count()).toBe(0);
      await page.locator(".ofs-stages").first().waitFor();
    });
  });
});
