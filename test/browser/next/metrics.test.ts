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
  ["ninety-days", /Tasks finished\s+48\s+↑\s+up\s+17% vs previous 90 days/],
  ["by-model", /Tasks by model/],
  ["one-worker", /Worker\s*·\s*reviewer/],
  ["all-time", /Tasks finished\s+48\s+6 failed · 3 cancelled/],
  ["one-task", /↑\s+up\s+new vs previous 90 days/],
  ["none-today", /No task finished in this range: today\./],
  ["none-in-range", /No task finished in this range: last 90 days\./],
  ["none-ever", /No task of this factory has finished yet\./],
  ["unreadable", /written by a newer version of the runtime/],
  ["long-names", /implementation-checkpoint-implementation-checkpoint-/],
  ["fields-absent", /Tasks finished\s+48\s+6 failed · 3 cancelled/],
  ["loading", /Tasks finished\s+Loading/],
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
            // A state that is loading keeps its read open, by design.
            await settled(page, { reading: state.endsWith("loading") });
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

/** Every card, heading, table, row and bar of the page. */
const boxes = (page: Page) =>
  boxesOf(
    page,
    "main .ofs-kpi, main .ofs-metric-card, main h2, main table, main tr, main .ofs-bar-rows > li, main .ofs-opening-row",
  );

describe("the board's sizes, in a window 1440 wide", () => {
  it("four numbers to a row, 16 apart and one height; the cards in the board's rows, 24 inside", async () => {
    await on(stateAt("ninety-days"), async (page) => {
      await page.setViewportSize({ width: 1440, height: 1800 });
      await page.getByRole("group", { name: "Tasks finished" }).waitFor();
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, "next-metrics-ninety-days-1440.png"),
      });
      const [sidebar] = await boxesOf(page, ".shell-sidebar");
      const kpis = await boxesOf(page, "main .ofs-kpi");
      expect(kpis.length).toBe(4);
      const [first, second] = kpis;
      if (!first || !second) throw new Error("there are four numbers");
      // The content starts 34 from the sidebar and is 1103 wide, as the Dashboard's.
      expect(first.x - (sidebar?.width ?? 0)).toBe(34);
      expect(new Set(kpis.map(({ height }) => height)).size).toBe(1);
      expect(new Set(kpis.map(({ y }) => y)).size).toBe(1);
      expect(Math.round(second.x - first.x - first.width)).toBe(16);
      expect(Math.round(first.width)).toBe(264);
      const cards = await boxesOf(page, "main .ofs-metric-card");
      expect(cards.length).toBe(7);
      // Two to a row, of one height and 16 apart, and the last over the whole width.
      for (const at of [0, 2, 4]) {
        const [left, right] = [cards[at], cards[at + 1]];
        if (!left || !right) throw new Error("the cards come in pairs");
        expect(left.y).toBe(right.y);
        expect(left.height).toBe(right.height);
        expect(Math.round(right.x - left.x - left.width)).toBe(16);
        expect(left.x).toBe(first.x);
      }
      expect(Math.round(cards[6]?.width ?? 0)).toBe(1103);
      const [title] = await boxesOf(page, "main .ofs-metric-title");
      expect(Math.round((title?.x ?? 0) - (cards[0]?.x ?? 0))).toBe(25);
      // The filters and the range are 32 high, the keys of the split 28.
      const pills = await boxesOf(page, "main .ofs-metric-filter");
      expect(pills.map(({ height }) => height)).toEqual([32, 32, 32, 32]);
    });
  });
});

describe.each(["light", "dark"] as const)("by keyboard (%s)", (colorScheme) => {
  it("a tab that is not built takes the focus and says so, and stays off", async () => {
    await on(
      stateAt("ninety-days"),
      async (page) => {
        const tab = page.getByRole("tab", { name: "Autonomy" });
        await page.getByRole("tab", { name: "Reliability" }).focus();
        await page.keyboard.press("ArrowLeft");
        await page.getByRole("tooltip", { name: "Not built yet" }).waitFor();
        expect(await tab.getAttribute("aria-disabled")).toBe("true");
        await page.keyboard.press("Enter");
        expect(await tab.getAttribute("aria-selected")).toBe("false");
        await page.getByRole("group", { name: "Tasks finished" }).waitFor();
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-metrics-not-built-${colorScheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
      },
      { colorScheme },
    );
  });

  it("a filter that is not built says so; the worker and the range are chosen from their menus", async () => {
    await on(
      stateAt("ninety-days"),
      async (page) => {
        await page.getByRole("button", { name: /^Repo/ }).focus();
        await page.getByRole("tooltip", { name: "Not built yet" }).waitFor();
        await page.getByRole("button", { name: /^Worker ./ }).focus();
        await page.keyboard.press("Enter");
        const reviewer = page.getByRole("menuitemradio", { name: "reviewer" });
        await reviewer.waitFor();
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-metrics-worker-menu-${colorScheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
        await reviewer.click();
        await expect
          .poll(() => page.locator("main").innerText())
          .toMatch(/Tasks finished\s+17\s/);
        await page.getByRole("button", { name: "Last 90 days" }).click();
        await page.getByRole("menuitemradio", { name: "All time" }).click();
        await page.getByRole("button", { name: "All time" }).waitFor();
        await expect
          .poll(() => page.locator("main").innerText())
          .not.toMatch(/vs previous/);
      },
      { colorScheme },
    );
  });

  it("the split is chosen beside its card, a row opens, and what a number means is said on focus", async () => {
    await on(
      stateAt("ninety-days"),
      async (page) => {
        await page.setViewportSize({ width: 1280, height: 2400 });
        await page.getByRole("table", { name: "Tasks by adapter" }).waitFor();
        await page.getByRole("button", { name: "Model", exact: true }).click();
        await page.getByRole("table", { name: "Tasks by model" }).waitFor();
        expect(
          await page
            .getByRole("button", { name: "Model", exact: true })
            .getAttribute("aria-pressed"),
        ).toBe("true");
        const curl = page.getByRole("button", { name: "curl", exact: true });
        await curl.focus();
        await page.keyboard.press("Enter");
        await page.getByText("curl -fsS https://registry.example").waitFor();
        await page
          .getByRole("button", { name: "About Tasks finished" })
          .focus();
        await page
          .getByRole("tooltip", { name: /last terminal event in the range/ })
          .waitFor();
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-metrics-by-model-open-${colorScheme}.png`),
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
      const finished = page.getByRole("group", { name: "Tasks finished" });
      await finished.waitFor();
      const link = finished.getByRole("link");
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
      // The workers are those the fixture's tasks ran on, and one of them narrows the numbers.
      await page.getByRole("button", { name: /^Worker ./ }).click();
      await page.getByRole("menuitemradio").nth(1).click();
      await expect
        .poll(() => new URL(page.url()).search)
        .toMatch(/^\?range=all&worker=\w/);
      await finished.getByRole("link").waitFor();
      await page.goBack();
      await link.click();
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe(`/${factory("storefront")}/tasks`);
      expect(new URL(page.url()).search).toMatch(/^\?ids=t-/);
    });
  });

  it("numbers that change over the live stream move no card, no heading, no table and no row", async () => {
    let changed = false;
    let live: Promise<unknown> = Promise.resolve();
    await on(
      `/${factory("storefront")}/metrics?range=all`,
      async (page) => {
        const finished = page.getByRole("group", { name: "Tasks finished" });
        await finished.waitFor();
        await page.getByRole("table", { name: "Tasks by adapter" }).waitFor();
        // The page hears of changes once its stream is open.
        await live;
        await settled(page);
        const was = await boxes(page);
        // Four numbers, seven cards with their headings, two tables, and their rows, at the least.
        expect(was.length).toBeGreaterThan(30);
        const text = await finished.innerText();
        changed = true;
        appendError(served(), taskId(served(), "waiting"), "something new");
        await expect.poll(() => finished.innerText()).toMatch(/1,00\d/);
        expect(await finished.innerText()).not.toBe(text);
        expect(await boxes(page)).toEqual(was);
      },
      {
        before: async (page) => {
          live = page.waitForResponse((response) =>
            response.url().includes("/api/live"),
          );
          await page.route("**/api/numbers?*", async (route) => {
            const response = await route.fetch();
            const numbers: NumbersResponse = await response.json();
            if (changed) {
              const { total } = numbers;
              numbers.tasks += 1_000;
              total.tasks += 1_000;
              for (const measure of [
                total.completed,
                total.failed,
                total.interventions.gateAnswersPerson.count,
                ...total.rework.stages,
                ...total.rework.failedChecks,
                ...numbers.denials,
                ...numbers.groups.map((group) => group.completed),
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
