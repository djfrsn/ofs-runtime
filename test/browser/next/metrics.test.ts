/**
 * The Metrics page in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=metrics/<id>`), in light and in dark, where axe finds nothing; its sizes
 * in the design's window; its menus and its tab that is not built, by keyboard; and over the fixture
 * home, numbers that change over the live stream, which move nothing. Every test ends by checking
 * that the policy was not violated and that every request was a GET (`shell-support.ts`). Each
 * state is also written as a picture to `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { NumbersResponse } from "../../../src/ui/server/api-types.js";
import { appendError, taskId } from "../app/support-tasks.js";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["ninety-days", /up from 30 in the 90 days before/],
  ["by-model", /Tasks by model, by how they ended/],
  ["all-time", /Every task that has finished: the first on/],
  ["one-task", /not recorded in the 90 days before/],
  ["none-today", /No task finished in this range: today\./],
  ["none-in-range", /No task finished in this range: last 90 days\./],
  ["none-ever", /No task of this factory has finished yet\./],
  ["unreadable", /written by a newer version of the runtime/],
  ["long-names", /implementation-checkpoint-implementation-checkpoint-/],
  ["fields-absent", /Tasks that finished from 2025-10-18 to 2026-01-15\.\s/],
  ["loading", /Loading the numbers/],
  ["unavailable", /The control room's server does not answer/],
];

const stateAt = (state: string) => `/workbench/shell?state=metrics/${state}`;

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

describe("every state of the Metrics page", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(STATES)(
      `%s (${colorScheme}): it says so, axe finds nothing, and no policy is broken`,
      async (state, words) => {
        await on(
          stateAt(state),
          async (page) => {
            // High enough to see the whole page in the picture.
            await page.setViewportSize({ width: 1280, height: 3400 });
            await expect
              .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
              .toMatch(words);
            await settled(page);
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `next-metrics-${state}-${colorScheme}.png`),
            });
            expect(await axeFinds(page)).toEqual([]);
            // The window and the page area are no wider than they are seen.
            const wider = await page.evaluate<number[]>(
              "[document.documentElement, document.querySelector('main')].map((e) => e.scrollWidth - e.clientWidth)",
            );
            expect(wider.filter((width) => width > 0)).toEqual([]);
          },
          { colorScheme },
        );
      },
    );
});

type Box = Record<"x" | "y" | "width" | "height", number>;

/** The box of everything in the page that the selector names. */
const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

/** Every card, heading, statistic, table and row of the page. */
const boxes = (page: Page) =>
  boxesOf(page, "main .kit-box, main h2, main .ofs-stat, main table, main tr");

describe("the sizes, in a window 1332 by 836", () => {
  it("the cards are as wide as the Dashboard's, three numbers to a row, 12 apart and one height", async () => {
    await on(stateAt("ninety-days"), async (page) => {
      await page.setViewportSize({ width: 1332, height: 836 });
      await page
        .getByRole("group", { name: "Completed", exact: true })
        .waitFor();
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, "next-metrics-ninety-days-1332.png"),
      });
      const [sidebar] = await boxesOf(page, ".shell-sidebar");
      const sections = await boxesOf(page, "main section.kit-box");
      expect(sections.length).toBe(6);
      for (const { x, width } of sections) {
        expect(x - (sidebar?.width ?? 0)).toBe(34);
        expect(width).toBe(995);
      }
      const cards = await boxesOf(page, "main .ofs-grid .kit-box");
      expect(cards.length).toBe(6);
      const [first, second, , fourth] = cards;
      if (!first || !second || !fourth) throw new Error("there are six cards");
      expect(new Set(cards.map(({ height }) => height)).size).toBe(1);
      expect(new Set(cards.map(({ width }) => Math.round(width))).size).toBe(1);
      expect(Math.round(second.x - first.x - first.width)).toBe(12);
      expect(Math.round(fourth.y - first.y - first.height)).toBe(12);
      expect(first.x).toBe(sections[0]?.x);
    });
  });
});

describe.each(["light", "dark"] as const)("by keyboard (%s)", (colorScheme) => {
  it("the tab that is not built takes the focus and says so, and stays off", async () => {
    await on(
      stateAt("ninety-days"),
      async (page) => {
        const tab = page.getByRole("tab", { name: "Efficiency" });
        await page.getByRole("tab", { name: "Reliability" }).focus();
        await page.keyboard.press("ArrowRight");
        await page.getByRole("tooltip", { name: "Not built yet" }).waitFor();
        expect(await tab.getAttribute("aria-disabled")).toBe("true");
        await page.keyboard.press("Enter");
        expect(await tab.getAttribute("aria-selected")).toBe("false");
        await page
          .getByRole("group", { name: "Completed", exact: true })
          .waitFor();
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-metrics-not-built-${colorScheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
      },
      { colorScheme },
    );
  });

  it("the range is chosen from its menu, and the numbers are those of that range", async () => {
    await on(
      stateAt("ninety-days"),
      async (page) => {
        await page.getByRole("button", { name: "Last 90 days" }).focus();
        await page.keyboard.press("Enter");
        const all = page.getByRole("menuitemradio", { name: "All time" });
        await all.waitFor();
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-metrics-range-menu-${colorScheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
        await all.click();
        await page.getByRole("button", { name: "All time" }).waitFor();
        await expect
          .poll(() => page.locator("main").innerText())
          .toMatch(/Every task that has finished/);
      },
      { colorScheme },
    );
  });

  it("the split is chosen from its menu and draws the groups, and a definition is said on focus", async () => {
    await on(
      stateAt("ninety-days"),
      async (page) => {
        await page.setViewportSize({ width: 1280, height: 3400 });
        await page.getByRole("button", { name: "No split" }).click();
        await page.getByRole("menuitemradio", { name: "By adapter" }).click();
        await page.getByRole("table", { name: "Tasks by adapter" }).waitFor();
        await page.getByRole("tab", { name: "Reliability" }).focus();
        const about = page.getByRole("button", {
          name: "What Completed means",
        });
        const reached = () =>
          about.evaluate((button) => button === document.activeElement);
        for (let stops = 0; stops < 6 && !(await reached()); stops += 1)
          await page.keyboard.press("Tab");
        await page
          .getByRole("tooltip", { name: /last terminal event in the range/ })
          .waitFor();
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-metrics-by-adapter-${colorScheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
      },
      { colorScheme },
    );
  });
});

describe("over the fixture home", () => {
  it("has the numbers of the factory's tasks, and a number leads to the tasks behind it", async () => {
    await on(`/${factory("storefront")}/metrics?range=all`, async (page) => {
      const completed = page.getByRole("group", {
        name: "Completed",
        exact: true,
      });
      await completed.waitFor();
      const link = completed.getByRole("link");
      const address = await link.getAttribute("href");
      expect(address).toMatch(
        new RegExp(`^/${factory("storefront")}/tasks\\?ids=t-`),
      );
      // The range is kept in the address: another one is a step that Back undoes.
      await page.getByRole("button", { name: "All time" }).click();
      await page.getByRole("menuitemradio", { name: "Last 30 days" }).click();
      await expect.poll(() => new URL(page.url()).search).toBe("?range=30d");
      await page.goBack();
      await page.getByRole("button", { name: "All time" }).waitFor();
      await link.click();
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe(`/${factory("storefront")}/tasks`);
      expect(new URL(page.url()).search).toMatch(/^\?ids=t-/);
    });
  });

  it("numbers that change over the live stream move no card, no table and no row", async () => {
    let changed = false;
    await on(
      `/${factory("storefront")}/metrics?range=all`,
      async (page) => {
        const completed = page.getByRole("group", {
          name: "Completed",
          exact: true,
        });
        await completed.waitFor();
        await expect
          .poll(() => page.locator("main").innerText())
          .toMatch(/Live · updated/);
        await settled(page);
        const was = await boxes(page);
        // Six cards, the sections with their headings and tables, and their rows, at the least.
        expect(was.length).toBeGreaterThan(30);
        const text = await completed.innerText();
        changed = true;
        appendError(served(), taskId(served(), "waiting"), "something new");
        await expect.poll(() => completed.innerText()).toMatch(/1,003/);
        expect(await completed.innerText()).not.toBe(text);
        expect(await boxes(page)).toEqual(was);
      },
      {
        before: async (page) => {
          await page.route("**/api/numbers?*", async (route) => {
            const response = await route.fetch();
            const numbers: NumbersResponse = await response.json();
            if (changed) {
              const { total } = numbers;
              for (const measure of [
                total.completed,
                total.failed,
                total.interventions.gateAnswers.count,
                total.rework.rejectedOutputs,
                ...total.rework.stages,
                ...numbers.denials,
              ])
                measure.value = (measure.value ?? 0) + 1_000;
              total.timeToCompletion.median.value = 86_400_000 * 12;
            }
            await route.fulfill({ response, json: numbers });
          });
        },
      },
    );
  });
});
