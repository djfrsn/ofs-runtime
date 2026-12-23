/**
 * The Factory definition page in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=definition/<id>`), in light and in dark, where axe finds nothing and
 * only the text of a file scrolls sideways; the sizes of the owner's board at 1440; the tree by the
 * keyboard. Every test ends by checking that the policy was not violated and that every request
 * was a GET (`shell-support.ts`). Each state is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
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

const { on, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["files", /52 lines/],
  ["a-worker", /this is text, never markup/],
  ["in-a-closed-folder", /rounding\.yaml/],
  ["warning", /the role reviewer is not mapped on this machine/],
  ["errors", /names a worker the factory does not have/],
  ["file-gone", /This file is not among the factory's files/],
  ["not-listed", /This file is not among the factory's files/],
  ["empty", /This factory has no file that defines it/],
  ["folder-unreadable", /the folder of this factory is not there/],
  ["long-names", /with-a-name-that-does-not-fit/],
  ["loading", /Loading the files/],
  ["unavailable", /The control room's server does not answer/],
];

async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

const stateAt = (state: string) => `/workbench/shell?state=definition/${state}`;

/** How much wider than it is seen each thing is that must not scroll sideways. */
const wider = (page: Page) =>
  page.evaluate<number[]>(
    "[document.documentElement, ...document.querySelectorAll('main, .kit-files, .kit-file-tree, .kit-file-findings')].map((e) => e.scrollWidth - e.clientWidth)",
  );

describe("every state of the Factory definition page", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(STATES)(
      `%s (${colorScheme}): it says so, axe finds nothing, and no policy is broken`,
      async (state, words) => {
        await on(
          stateAt(state),
          async (page) => {
            await page.setViewportSize({ width: 1280, height: 1900 });
            await expect
              .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
              .toMatch(words);
            // A state that is loading keeps its read open, by design.
            await settled(page, { reading: state.endsWith("loading") });
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `next-definition-${state}-${colorScheme}.png`),
            });
            expect(await axeFinds(page)).toEqual([]);
            expect((await wider(page)).filter((width) => width > 0)).toEqual(
              [],
            );
          },
          { colorScheme },
        );
      },
    );
});

type Box = Record<"x" | "y" | "width" | "height", number>;

const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

describe("the sizes of the board", () => {
  it("at 1440: rows of the tree of 28, a head of 64, numbers in a column of 44 with 14 after it, the tree 277 wide", async () => {
    await on(stateAt("warning"), async (page) => {
      await page.setViewportSize({ width: 1440, height: 1500 });
      await page.locator(".kit-code-line").first().waitFor();
      await settled(page);
      const rows = await boxesOf(page, ".kit-file-row");
      expect(new Set(rows.map(({ height }) => height))).toEqual(new Set([28]));
      const [head] = await boxesOf(page, ".kit-file-head");
      expect(head?.height).toBe(64);
      const numbers = await boxesOf(page, ".kit-code-number");
      expect(new Set(numbers.map(({ width }) => width))).toEqual(new Set([58]));
      const [tree] = await boxesOf(page, ".kit-file-tree");
      const [pane] = await boxesOf(page, ".kit-file-pane");
      expect(Math.round(tree?.width ?? 0)).toBe(277);
      expect(pane?.y).toBe(tree?.y);
      const [finding] = await boxesOf(page, ".kit-file-finding");
      expect(finding?.height).toBe(48);
    });
  });

  it("narrow: the text goes under the tree, and a long line scrolls in its own box", async () => {
    await on(stateAt("long-names"), async (page) => {
      await page.setViewportSize({ width: 600, height: 1400 });
      await page.locator(".kit-code-line").first().waitFor();
      await settled(page);
      const [tree] = await boxesOf(page, ".kit-file-tree");
      const [pane] = await boxesOf(page, ".kit-file-pane");
      expect((pane?.y ?? 0) > (tree?.y ?? 0)).toBe(true);
      expect((await wider(page)).filter((width) => width > 0)).toEqual([]);
      const code = await page.evaluate<number>(
        "(() => { const e = document.querySelector('.kit-code'); return e.scrollWidth - e.clientWidth; })()",
      );
      expect(code).toBeGreaterThan(0);
    });
  });
});

describe("the tree by the keyboard", () => {
  it("Enter on a folder closes it, and on a file opens the file", async () => {
    await on(stateAt("files"), async (page) => {
      const tree = page.getByRole("navigation", { name: "Repository files" });
      await tree.getByRole("button", { name: "scorers" }).focus();
      await page.keyboard.press("Enter");
      await tree.getByText("1 file", { exact: true }).waitFor();
      await tree.locator('[title="workers/planner/worker.md"]').focus();
      await page.keyboard.press("Enter");
      await page
        .getByRole("region", { name: "workers/planner/worker.md" })
        .waitFor();
    });
  });
});

describe("over the real server and the fixture home", () => {
  it("shows the factory file, opens a worker's file from the tree, and names it in the address", async () => {
    await on(`/${factory("storefront")}/definition`, async (page) => {
      const main = page.locator("main");
      await main.locator(".kit-code-line").first().waitFor();
      expect(await main.locator(".kit-file-head").innerText()).toMatch(
        /^factory\.yaml\s+\d+ lines/,
      );
      const worker = main.locator('.kit-file-tree [title$="/worker.md"]');
      const name = await worker.first().getAttribute("title");
      await worker.first().click();
      await page.getByRole("region", { name: name ?? "" }).waitFor();
      expect(new URL(page.url()).searchParams.get("file")).toBe(name);
      // The address alone opens the same file.
      await page.reload();
      await page.getByRole("region", { name: name ?? "" }).waitFor();
    });
  });
});
