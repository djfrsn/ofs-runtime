/**
 * The acceptance criteria on the page of a task, in a real browser: each state over the made-up
 * server in light and in dark, where axe finds nothing; that a line of what happened opens to the
 * list in place and moves nothing over it; and the Evidence view's card at the design's sizes, its
 * rows by pointer and by keyboard, and on a phone.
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
import { openEarlier, servedShell } from "./shell-support.js";
import { inEachScheme, settled, style } from "./support.js";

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
  ["evidence-met", /Acceptance criteria\s+7 of 7 met/],
  [
    "evidence-unmet",
    /Acceptance criteria\s+5 of 7 met[\s\S]*Not met[\s\S]*Not proven/,
  ],
  ["evidence-not-reviewed", /Acceptance criteria\s+Not reviewed yet/],
  ["evidence-one", /Acceptance criteria\s+1 of 1 met/],
  [
    "evidence-proposed",
    /3 proposed, not in force until gate criteria is answered/,
  ],
  ["evidence-none", /Completed in 58m/],
  [
    "evidence-no-proposal",
    /No criteria could be proposed: the worker returned no list/,
  ],
  ["evidence-long", /Acceptance criteria\s+1 of 2 met/],
];

/** The states whose words are in a stage before the current one, which is opened here. */
const EARLIER = new Set(["criteria-in-force", "criteria-met"]);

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
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and nothing is wider than it is seen",
    async (state, words) => {
      await on(`/workbench/shell?state=task/${state}`, async (page) => {
        await page.setViewportSize({ width: 1332, height: 1900 });
        if (EARLIER.has(state)) await openEarlier(page);
        await expect
          .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
          .toMatch(words);
        await settled(page);
        // In what happened, every line of the criteria is opened, so the list is checked too.
        for (const line of await page
          .locator(".ofs-acceptance-opener button[aria-expanded=false]")
          .all()
          .then((lines) => lines.toReversed()))
          await line.click();
        // So is every criterion.
        for (const row of await page
          .locator(".ofs-acceptance-row > details:not([open]) > summary")
          .all()
          .then((rows) => rows.toReversed()))
          await row.click();
        await inEachScheme(page, async (colorScheme) => {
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
        });
      });
    },
  );

  it("a line of what happened opens to the list in place, and closes again: nothing over it moves", async () => {
    await on("/workbench/shell?state=task/criteria-in-force", async (page) => {
      await page.setViewportSize({ width: 1332, height: 1900 });
      await openEarlier(page);
      const line = page.locator(".ofs-acceptance-opener button").last();
      await line.waitFor();
      await settled(page);
      const before = await boxOf(page, ".ofs-acceptance-opener button", 1);
      const stage = await boxOf(page, ".ofs-stage-row");
      expect(await page.locator(".ofs-acceptance").count()).toBe(0);
      const arrow = line.locator(".kit-icon").first();
      expect(await pointsOf(arrow)).toBe("right");
      await line.click();
      // It comes with a movement of its own, and is the whole list at its end.
      const card = page.locator(".ofs-acceptance");
      await card.waitFor();
      expect(
        await page.evaluate(
          "getComputedStyle(document.querySelector('.ofs-acceptance-opener .ofs-line-fold-body')).animationName",
        ),
      ).toBe("ofs-line-fold-in");
      await settled(page);
      expect(await line.getAttribute("aria-expanded")).toBe("true");
      expect(await pointsOf(arrow)).toBe("down");
      expect(await card.locator(".ofs-acceptance-row").count()).toBe(3);
      await expect
        .poll(() => card.innerText())
        .toMatch(/approved at gate criteria by sam/);
      expect(await boxOf(page, ".ofs-acceptance-opener button", 1)).toEqual(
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
      // The timeline has the list too, and is in the document until its leaving is over.
      await page
        .getByRole("tabpanel", { name: "Evidence" })
        .locator(".ofs-acceptance")
        .waitFor();
      await expect.poll(() => card.count()).toBe(1);
      await settled(page);
      // As the drawing: the arrow 15 from the card's edge, the mark 37, the words 61.
      const box = await boxOf(page, ".ofs-acceptance");
      const summary = ".ofs-acceptance-row > details > summary";
      const arrow = await boxOf(page, `${summary} > .kit-icon`);
      const mark = await boxOf(page, `${summary} > .kit-icon`, 1);
      const text = await boxOf(page, ".ofs-acceptance-line");
      expect(Math.round(arrow.x - box.x)).toBe(15);
      expect(Math.round(mark.x - box.x)).toBe(37);
      expect([arrow.width, mark.width]).toEqual([14, 16]);
      expect(Math.round(text.x - box.x)).toBe(61);
      expect(await card.locator(".ofs-acceptance-row").count()).toBe(4);
      const removed = card.locator('[data-mark="removed"]');
      await removed.locator("summary").click();
      expect(await removed.innerText()).toMatch(/Removed at gate ship by sam/);
      await page.getByRole("tab", { name: "Timeline" }).click();
      await page.locator(".ofs-stages").first().waitFor();
      // The list is there too, in the newest row, which is open.
      await expect.poll(() => card.count()).toBe(1);
      expect(
        await page.locator(".ofs-acceptance-opener .ofs-acceptance").count(),
      ).toBe(1);
    });
  });
});

describe("a row of the card", () => {
  it("is opened and closed by the pointer and by the keyboard: it is cut closed and whole open, and no row over it moves", async () => {
    await on("/workbench/shell?state=task/evidence-met", async (page) => {
      await page.setViewportSize({ width: 1332, height: 1900 });
      const rows = page.locator(".ofs-acceptance-row > details");
      await rows.first().waitFor();
      await settled(page);
      const heights = await page.evaluate<number[]>(
        "[...document.querySelectorAll('.ofs-acceptance-row > details > summary')].map((e) => e.getBoundingClientRect().height)",
      );
      expect(heights).toEqual(Array.from({ length: 7 }, () => 42));
      const long = rows.nth(4);
      const line = long.locator(".ofs-acceptance-line");
      const cut = () =>
        line.evaluate((e) => (e.scrollWidth > e.clientWidth ? "cut" : "whole"));
      const arrow = long.locator(".kit-icon").first();
      const over = await boxOf(page, ".ofs-acceptance-row", 3);
      expect([await cut(), await pointsOf(arrow)]).toEqual(["cut", "right"]);
      await long.locator("summary").click();
      await settled(page);
      expect([await cut(), await pointsOf(arrow)]).toEqual(["whole", "down"]);
      expect(await boxOf(page, ".ofs-acceptance-row", 3)).toEqual(over);
      // The next stop of the keyboard is the way to its file; Enter on the row closes it.
      await page.keyboard.press("Tab");
      expect(await page.locator(":focus").innerText()).toBe(
        "nightly.test.ts:103",
      );
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Enter");
      await settled(page);
      expect([await cut(), await pointsOf(arrow)]).toEqual(["cut", "right"]);
      expect(await style(long.locator("summary"), "outline-style")).toBe(
        "solid",
      );
    });
  });

  it("leaves the icon of a way to the forge as it is everywhere, and draws only its own mark finer", async () => {
    await on("/workbench/shell?state=task/evidence-long", async (page) => {
      const row = page.locator(".ofs-acceptance-row").first();
      await row.locator("summary").click();
      const icon = row.locator(".ofs-acceptance-places .kit-icon");
      await icon.waitFor();
      expect([
        await style(icon, "stroke-width"),
        await style(icon, "margin-top"),
      ]).toEqual(["1.5px", "-4px"]);
      const mark = row.locator("summary > .kit-icon").nth(1);
      expect([
        await style(mark, "stroke-width"),
        await style(mark, "margin-top"),
      ]).toEqual(["1.13px", "2px"]);
    });
  });

  it.each(["evidence-unmet", "evidence-one", "evidence-long"])(
    "%s on a phone: nothing is wider than the page, and under reduced motion no arrow turns",
    async (state) => {
      await on(
        `/workbench/shell?state=task/${state}`,
        async (page) => {
          await page.setViewportSize({ width: 390, height: 844 });
          await page.locator(".ofs-acceptance-row").first().waitFor();
          await settled(page);
          const wider = await page.evaluate<number[]>(
            "[document.documentElement, ...document.querySelectorAll('.ofs-acceptance, .ofs-acceptance-body')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
          const arrow = page
            .locator(".ofs-acceptance-row > details > summary > .kit-icon")
            .first();
          const before = await pointsOf(arrow);
          await page
            .locator(".ofs-acceptance-row > details > summary")
            .first()
            .click();
          expect(await pointsOf(arrow)).toBe(
            before === "right" ? "down" : "right",
          );
          await page.locator(".ofs-acceptance").screenshot({
            path: join(SHOTS, `next-task-${state}-phone.png`),
          });
        },
        { reducedMotion: "reduce" },
      );
    },
  );
});
