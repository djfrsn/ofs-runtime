/**
 * The pull request on a task's page as its forge has it, in a real browser: each state over the
 * made-up server (`/workbench/shell?state=task/<id>`), in light, in dark and on a narrow window,
 * where axe finds nothing and nothing is wider than it is seen. How the card of all its checks
 * looks is the workbench's (`pull-card`, `pull-checks`). Every test ends by checking that the policy was not
 * violated and that every request was a GET (`shell-support.ts`).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["delivered", /Open\s+CI\s+2 of 3 passed/],
  ["checks-running", /Draft\s+CI\s+0 of 3 passed/],
  ["checks-failed", /CI\s+2 of 4 passed/],
  ["checks-passed", /CI\s+3 of 3 passed/],
  ["checks-none", /State\s+Open$/],
  ["checks-older", /State\s+Open/],
  ["checks-other", /CI\s+\d of 1 passed/],
  ["checks-unread", /CI\s+Not read/],
  ["checks-stale", /passed · not up to date/],
  ["checks-kept", /passed · read 5m ago/],
  ["pull-logged", /Merged\s+CI\s+Reading…/],
  ["checks-many", /CI\s+20 of 23 passed/],
  ["pull-merged", /#132[\s\S]*Merged/],
  ["pull-closed", /#132[\s\S]*Closed/],
  ["pull-landed", /#132[\s\S]*Merged/],
];

/** The block of the delivery, which is the newest and so is open. */
const block = (page: Page) => page.locator(".ofs-block").last();

const opened = async (page: Page, words: RegExp, width = 1332) => {
  await page.setViewportSize({ width, height: 2600 });
  await expect
    .poll(() => block(page).innerText(), { timeout: 10_000 })
    .toMatch(words);
  await page.evaluate("document.fonts.ready.then(() => true)");
  await settled(page);
};

async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

/** How far each part of the block, and the page, is wider than it is seen. */
const wider = (page: Page) =>
  page.evaluate<number[]>(
    "[document.documentElement, ...document.querySelectorAll('main, .ofs-block, .ofs-block dd')].map((e) => e.scrollWidth - e.clientWidth).filter((width) => width > 0)",
  );

describe("every state of a task's pull request", () => {
  for (const [look, colorScheme, width] of [
    ["light", "light", 1332],
    ["dark", "dark", 1332],
    ["narrow", "light", 390],
  ] as const)
    it.each(STATES)(
      `%s (${look}): it says so, axe finds nothing, and nothing is wider than it is seen`,
      async (state, words) => {
        await on(
          `/workbench/shell?state=task/${state}`,
          async (page) => {
            await opened(page, words, width);
            mkdirSync(SHOTS, { recursive: true });
            await block(page).screenshot({
              path: join(SHOTS, `next-pull-${state}-${look}.png`),
            });
            expect(await axeFinds(page)).toEqual([]);
            expect(await wider(page)).toEqual([]);
          },
          { colorScheme },
        );
      },
    );
});

describe("beside the timeline", () => {
  it("the tab Artifacts has the pull request in a line", async () => {
    await on("/workbench/shell?state=task/delivered", async (page) => {
      await opened(page, /2 of 3/);
      await page.getByRole("tab", { name: "Artifacts" }).click();
      // The task was reviewed, so the page of its reviews is listed after it.
      const entry = page.locator(".ofs-artifact", { hasText: "#132" });
      expect(await entry.innerText()).toMatch(
        /#132\s+2\/3[\s\S]*Build the search index at night/,
      );
      mkdirSync(SHOTS, { recursive: true });
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, "next-pull-artifacts.png"),
        clip: { x: 900, y: 0, width: 432, height: 700 },
      });
      expect(await axeFinds(page)).toEqual([]);
    });
  });
});
