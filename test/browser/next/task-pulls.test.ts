/**
 * The pull request on a task's page as its forge has it, in a real browser: each state over the
 * made-up server (`/workbench/shell?state=task/<id>`), in light, in dark and on a narrow window,
 * where axe finds nothing and nothing is wider than it is seen; the design's sizes; and that a
 * running check's time counts on in its place. Every test ends by checking that the policy was not
 * violated and that every request was a GET (`shell-support.ts`).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { settled, style } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["delivered", /2\/3[\s\S]*1 running · GitHub Actions/],
  ["checks-running", /0\/3[\s\S]*2 running · 1 waiting/],
  ["checks-failed", /2\/4[\s\S]*1 failed/],
  ["checks-passed", /3\/3/],
  ["checks-none", /No checks/],
  ["checks-older", /the forge still answers for\s+3dd1c07/],
  ["checks-other", /which this task did not push/],
  ["checks-unread", /gh is not signed in/],
  ["checks-stale", /may have changed since/],
  ["checks-kept", /read 5m ago/],
  ["pull-logged", /Reading them from the forge[\s\S]*this change landed/],
  ["checks-many", /8 more passed[\s\S]*2 skipped/],
  ["pull-merged", /#132/],
  ["pull-closed", /#132/],
  ["pull-landed", /landed this change with its own push/],
];

const opened = async (page: Page, words: RegExp, width = 1332) => {
  await page.setViewportSize({ width, height: 2600 });
  await page.getByRole("button", { name: "CI checks" }).click();
  await expect
    .poll(() => page.locator(".ofs-pull").innerText(), { timeout: 10_000 })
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

/** How far each part of the card, and the page, is wider than it is seen. */
const wider = (page: Page) =>
  page.evaluate<number[]>(
    "[document.documentElement, ...document.querySelectorAll('main, .ofs-pull, .ofs-pull-checks, .ofs-pull-check')].map((e) => e.scrollWidth - e.clientWidth).filter((width) => width > 0)",
  );

type Box = Record<"x" | "y" | "width" | "height", number>;

const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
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
            await page.locator(".ofs-pull").screenshot({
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

describe("the card of the pull request", () => {
  it("a running check's time counts on, in tabular numbers, and no box of the rows moves", async () => {
    await on("/workbench/shell?state=task/delivered", async (page) => {
      await opened(page, /Running/);
      const time = page.locator(".ofs-pull-check-time").first();
      const parts =
        ".ofs-pull, .ofs-pull-check, .ofs-pull-check-words, .ofs-pull-check-state, .ofs-pull-check-time";
      const first = await time.innerText();
      const before = await boxesOf(page, parts);
      await expect
        .poll(() => time.innerText(), { timeout: 5000 })
        .not.toBe(first);
      expect(await time.innerText()).toMatch(/^\dm \d\ds$/);
      expect(await style(time, "font-variant-numeric")).toContain(
        "tabular-nums",
      );
      expect(await boxesOf(page, parts)).toEqual(before);
    });
  });

  it("the design's sizes of a row, in a window 1332 wide", async () => {
    await on("/workbench/shell?state=task/delivered", async (page) => {
      await opened(page, /Running/);
      const rows = await boxesOf(page, ".ofs-pull-check");
      const marks = await boxesOf(page, ".ofs-pull-check-mark");
      const times = await boxesOf(page, ".ofs-pull-check-time");
      expect(rows.map(({ height }) => height)).toEqual([39, 39, 39]);
      expect(marks.map(({ width, height }) => [width, height])).toEqual(
        Array.from({ length: 3 }, () => [18, 18]),
      );
      expect(times.map(({ width }) => width)).toEqual([56, 56, 56]);
    });
  });

  it("the description opens and closes from the keyboard, as text and never as markup", async () => {
    await on("/workbench/shell?state=task/delivered", async (page) => {
      await opened(page, /Running/);
      await page.getByRole("button", { name: "PR description" }).focus();
      await page.keyboard.press("Enter");
      const words = page.locator(".ofs-pull-words");
      await words.waitFor();
      await settled(page);
      expect(await words.innerText()).toContain("<script>alert(1)</script>");
      expect(await words.locator("script").count()).toBe(0);
      // Markdown is drawn as elements, and a link of it opens apart.
      expect(await words.locator("strong").textContent()).toBe("night");
      expect(await words.getByRole("listitem").count()).toBe(2);
      const link = words.getByRole("link");
      expect(await link.getAttribute("rel")).toBe("noopener noreferrer");
      expect(await link.getAttribute("target")).toBe("_blank");
      expect(await axeFinds(page)).toEqual([]);
      expect(await wider(page)).toEqual([]);
      await page.keyboard.press("Enter");
      await words.waitFor({ state: "detached" });
    });
  });

  it("the tab Artifacts has the pull request in a line", async () => {
    await on("/workbench/shell?state=task/delivered", async (page) => {
      await opened(page, /Running/);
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
