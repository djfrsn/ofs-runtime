/**
 * The commits of a task and the files it changed, in a real browser: each state over the made-up
 * server (`/workbench/shell?state=task/<id>`), in light, in dark and on a narrow window, where axe
 * finds nothing and nothing is wider than it is seen; the design's sizes of a card and of a row;
 * and that a commit opens from the keyboard while a file's lines, which are not built, do not.
 * Every test ends by checking that the policy was not violated and that every request was a GET
 * (`shell-support.ts`).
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
  ["changes-commits", /2 commits[\s\S]*4a1c07b[\s\S]*3 files · 33m ago/],
  ["changes-files", /5 files · \+142[\s\S]*−18[\s\S]*docs\/search\.md/],
  ["changes-files-more", /1,320 files[\s\S]*and 1314 more/],
  ["changes-files-log", /53\+ files[\s\S]*Not recorded: the lines of a change/],
  ["changes-commits-log", /Implement · visit 2\s+63 files · 14m ago/],
  ["changes-none", /This task has no commit\./],
];

/** The card comes as one closed line, and is opened here; one with nothing in it has no such line. */
const opened = async (page: Page, words: RegExp, width = 1332) => {
  await page.setViewportSize({ width, height: 2600 });
  await page.locator(".ofs-commits").waitFor();
  await page
    .getByText(/^Reading (?:the task|what)/)
    .waitFor({ state: "detached" });
  const line = page.locator(
    ".ofs-commits > .ofs-line-fold > .ofs-line-fold-line button",
  );
  if ((await line.count()) > 0) {
    expect(await line.getAttribute("aria-expanded")).toBe("false");
    // By its key and not by a press: what is focused after it is in sight, and says its words.
    await line.press("Enter");
  }
  await expect
    .poll(() => page.locator(".ofs-commits").innerText(), { timeout: 10_000 })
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

/** How far each part of the card, the list beside it and the page are wider than they are seen. */
const wider = (page: Page) =>
  page.evaluate<number[]>(
    "[document.documentElement, ...document.querySelectorAll('main, .ofs-documents, .ofs-commits, .ofs-commits-row, .ofs-commits-paths, .ofs-artifacts, .ofs-artifact-way')].map((e) => e.scrollWidth - e.clientWidth).filter((width) => width > 0)",
  );

type Box = Record<"x" | "y" | "width" | "height", number>;

const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

describe("every state of what a task changed", () => {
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
            await page.screenshot({
              path: join(SHOTS, `next-task-${state}-${look}.png`),
            });
            expect(await axeFinds(page)).toEqual([]);
            expect(await wider(page)).toEqual([]);
          },
          { colorScheme },
        );
      },
    );
});

describe("the card of the files a task changed", () => {
  it("the design's sizes: the head, a row and its mark, and the colours of the lines", async () => {
    await on("/workbench/shell?state=task/changes-files", async (page) => {
      await opened(page, /5 files/);
      const [head] = await boxesOf(
        page,
        ".ofs-commits > .ofs-line-fold > .ofs-line-fold-line",
      );
      expect(head?.height).toBe(50);
      const rows = await boxesOf(page, ".ofs-commits-row");
      expect(rows).toHaveLength(5);
      // 8px over and under a line of 12.5px; from the second on, the line over it.
      expect(new Set(rows.slice(1).map(({ height }) => height)).size).toBe(1);
      expect(rows[0]?.height).toBeGreaterThanOrEqual(30);
      expect(rows[0]?.height).toBeLessThanOrEqual(33);
      const marks = await boxesOf(page, ".ofs-commits-turn > svg");
      expect(marks.map(({ width, height }) => [width, height])).toEqual(
        Array.from({ length: 5 }, () => [14, 14]),
      );
      const card = page.locator(".ofs-commits > .ofs-line-fold");
      expect(await style(card, "border-radius")).toBe("12px");
      const path = page.locator(".ofs-commits-path").first();
      expect(await style(path, "font-size")).toBe("12px");
      expect(await style(path, "font-family")).toMatch(/Mono/);
      const added = page.locator('.ofs-commits-row [data-kind="added"]');
      const removed = page.locator('.ofs-commits-row [data-kind="removed"]');
      expect(await style(added.first(), "color")).toBe("rgb(21, 128, 61)");
      expect(await style(removed.first(), "color")).toBe("rgb(180, 47, 47)");
      expect(await style(added.first(), "font-variant-numeric")).toContain(
        "tabular-nums",
      );
    });
  });

  it("a file's lines are not built: its mark takes the focus, says so, and opens nothing", async () => {
    await on("/workbench/shell?state=task/changes-files", async (page) => {
      await opened(page, /5 files/);
      const mark = page.getByRole("button", {
        name: "Show the lines of src/search/index.ts",
      });
      expect(await mark.getAttribute("aria-disabled")).toBe("true");
      await mark.focus();
      await expect
        .poll(() => page.getByRole("tooltip").innerText(), { timeout: 5000 })
        .toBe("Not built yet");
      // The tooltip may go at the press; the card gains no row and the mark opens nothing.
      await page.keyboard.press("Enter");
      await settled(page);
      expect(await page.locator(".ofs-commits li").count()).toBe(5);
      expect(await mark.getAttribute("aria-expanded")).toBeNull();
      expect(
        await page.locator(".ofs-commits-path").allInnerTexts(),
      ).toHaveLength(5);
    });
  });
});

describe("the card of a task's commits", () => {
  it("a commit opens and closes from the keyboard, and leads to its visit and to its forge", async () => {
    await on("/workbench/shell?state=task/changes-commits", async (page) => {
      await opened(page, /2 commits/);
      const turn = page.getByRole("button", { name: /^4a1c07b/ });
      await turn.focus();
      await page.keyboard.press("Enter");
      expect(await turn.getAttribute("aria-expanded")).toBe("true");
      expect(
        await page.locator(".ofs-commits-paths > li").allInnerTexts(),
      ).toEqual([
        "src/search/index.ts",
        "src/search/swap.ts",
        "test/search/swap.test.ts",
      ]);
      await page.keyboard.press("Enter");
      expect(await turn.getAttribute("aria-expanded")).toBe("false");
      expect(await page.locator(".ofs-commits-paths").count()).toBe(0);
      const row = page.locator(".ofs-commits-commit").first();
      expect(
        await row
          .getByRole("link")
          .evaluateAll((all) => all.map((one) => one.getAttribute("href"))),
      ).toEqual([
        expect.stringMatching(/\/tasks\/t-pull1\?stage=1$/),
        "https://github.com/example-org/storefront/commit/4a1c07be2a4f5d6e7f8091a2b3c4d5e6f7081920",
      ]);
    });
  });

  it("the ways at the foot of the list lead to both, and the one that is open is marked", async () => {
    await on("/workbench/shell?state=task/changes-commits", async (page) => {
      await opened(page, /2 commits/);
      const ways = page.locator(".ofs-artifact-way");
      expect(await ways.allInnerTexts()).toEqual([
        expect.stringMatching(/^Commits\s*2$/),
        expect.stringMatching(/^Files changed\s*5\s*\+142[\s\S]*−18/),
      ]);
      expect(await ways.first().getAttribute("aria-current")).toBe("true");
      await ways.nth(1).click();
      await expect
        .poll(() => page.locator(".ofs-commits").innerText(), { timeout: 5000 })
        .toMatch(/5 files/);
      expect(await ways.nth(1).getAttribute("aria-current")).toBe("true");
      await page.getByRole("button", { name: "Back to task" }).click();
      await page.getByRole("tab", { name: "Timeline" }).waitFor();
    });
  });
});
