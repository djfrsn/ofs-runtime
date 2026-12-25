/**
 * What a task's page says of a delivery, a review and a command, in a real browser: each state
 * over the made-up server (`/workbench/shell?state=task/<id>`), in light and in dark, where axe
 * finds nothing and nothing is wider than it is seen; that a stream that breaks and returns moves no box
 * of what happened; and that the time to the next start counts down in its place. Every test ends
 * by checking that the policy was not violated and that every request was a GET
 * (`shell-support.ts`).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { openEarlier, servedShell } from "./shell-support.js";
import { inEachScheme, settled, style } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["delivered", /Completed in 1m · opened PR #132[\s\S]*View on GitHub/],
  ["delivery-failed", /Delivery failed/],
  ["conflict", /Sent back to\s+implement-worker\s+at Implement/],
  ["review-loop", /Review round 2[\s\S]*Review skipped/],
  ["landing", /landing: in the merge queue[\s\S]*Runs again in/],
  ["command-ran", /Unit tests[\s\S]*38s/],
  ["landing-failed", /the gate\s+ship\s+was opened again/],
  ["course-long", /a-name-with-no-place-to-break-anywhere-in-it/],
];

async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

/** The parts of the kit that say what a visit did. */
const PARTS =
  ".ofs-body-row, .ofs-body-steps, .ofs-body-note, .ofs-body-back, .ofs-pull, .ofs-wait, .ofs-wait-tile, .ofs-round-card, .ofs-round-line, .ofs-stage-row";

type Box = Record<"x" | "y" | "width" | "height", number>;

const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

/** The state with its earlier stages opened: what they did is what is looked at. */
const opened = async (page: Page, words: RegExp) => {
  await page.setViewportSize({ width: 1332, height: 2300 });
  await openEarlier(page);
  await expect
    .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
    .toMatch(words);
  // The letters of code come with their own font: a box is measured once it is there.
  await page.evaluate("document.fonts.ready.then(() => true)");
  await settled(page);
};

describe("every state of what a task's stages did", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and nothing is wider than it is seen",
    async (state, words) => {
      await on(`/workbench/shell?state=task/${state}`, (page) =>
        inEachScheme(page, async (colorScheme) => {
          await opened(page, words);
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(SHOTS, `next-task-${state}-${colorScheme}.png`),
          });
          expect(await axeFinds(page)).toEqual([]);
          const wider = await page.evaluate<number[]>(
            "[document.documentElement, ...document.querySelectorAll('main, .ofs-record-page, .ofs-stages, .ofs-pull, .ofs-wait, .ofs-round-card, .ofs-body-back')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
          // Nothing says "run" for a task; a stage runs, and a command is started again.
          expect(await page.locator("main").innerText()).not.toMatch(
            /\b(?<!has )runs?\b(?! again)/,
          );
        }),
      );
    },
  );
});

describe("when the stream breaks and returns", () => {
  it.each([
    ["delivered", /opened PR #132/],
    ["review-loop", /Review round 2/],
    ["landing", /landing: in the merge queue/],
  ] as const)(
    "%s: every box of what happened is where it was",
    async (state, words) => {
      await on(`/workbench/shell?state=task/${state}`, async (page) => {
        await opened(page, words);
        const before = await boxesOf(page, PARTS);
        expect(before.length).toBeGreaterThan(3);
        const live = (said: RegExp) =>
          expect
            .poll(() => page.locator(".shell-live").innerText())
            .toMatch(said);
        await page.getByRole("button", { name: "The stream breaks" }).click();
        await live(/Paused since/);
        await page.getByRole("button", { name: "The stream returns" }).click();
        await live(/^$/);
        // What is stale is read again a moment after the stream's word.
        await page.waitForTimeout(600);
        await settled(page);
        expect(await boxesOf(page, PARTS)).toEqual(before);
      });
    },
  );
});

describe("a command that waits", () => {
  it("the time to the next start counts down, in tabular numbers, and no box of the card moves", async () => {
    await on("/workbench/shell?state=task/landing", async (page) => {
      await opened(page, /Runs again in/);
      const value = page.locator(".ofs-wait-tile .ofs-wait-value").first();
      const first = await value.innerText();
      const before = await boxesOf(
        page,
        ".ofs-wait, .ofs-wait-tile, .ofs-wait-value, .ofs-wait-state",
      );
      await expect
        .poll(() => value.innerText(), { timeout: 5000 })
        .not.toBe(first);
      await page.waitForTimeout(2100);
      expect(await value.innerText()).toMatch(/^(\d+m )?\d+s$|^now$/);
      expect(await style(value, "font-variant-numeric")).toContain(
        "tabular-nums",
      );
      const after = await boxesOf(
        page,
        ".ofs-wait, .ofs-wait-tile, .ofs-wait-value, .ofs-wait-state",
      );
      // The digits change and their widths do not: every box, to the pixel.
      expect(after.map(({ x, y, height }) => [x, y, height])).toEqual(
        before.map(({ x, y, height }) => [x, y, height]),
      );
      expect(after[0]?.width).toBe(before[0]?.width);
    });
  });

  it("the design's sizes of the card, in a window 1332 wide", async () => {
    await on("/workbench/shell?state=task/landing", async (page) => {
      await opened(page, /Runs again in/);
      const [head] = await boxesOf(page, ".ofs-wait-head");
      const tiles = await boxesOf(page, ".ofs-wait-tile");
      const bars = await boxesOf(page, ".ofs-wait-strip > [role=img] > span");
      expect(head?.height).toBe(51);
      expect(tiles.map(({ height }) => height)).toEqual([75, 75, 75]);
      expect(
        new Set(bars.map(({ width, height }) => `${width}x${height}`)),
      ).toEqual(new Set(["14x30"]));
    });
  });
});
