/**
 * The Metrics page in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=metrics/<id>`), in light and in dark, where axe finds nothing; its chart
 * in a narrow window; its menus and its tab that is not built, by keyboard; and over the fixture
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
import { appendError, taskId } from "./fixture.js";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** The fullest, the longest and the empty states, and those drawn in a way of their own. The page's own tests open the others. */
const STATES: [state: string, words: RegExp][] = [
  [
    "ninety-days",
    /Done autonomously\s+About Done autonomously\s+64%\s+268 of 420 tasks/,
  ],
  ["by-model", /Tasks by model/],
  ["one-worker", /Worker\s*·\s*Reviewer/],
  ["all-time", /268 of 420 tasks that ended/],
  ["too-few", /7 tasks ended in the last 7 days\./],
  ["none-ever", /No task of this factory has finished yet\./],
  ["unreadable", /written by a newer version of the runtime/],
  ["long-names", /implementation-checkpoint-implementation-checkpoint-/],
  ["fields-absent", /Not recorded/],
  ["loading", /About Done autonomously\s+Loading/],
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
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (state, words) => {
      await on(stateAt(state), (page) =>
        inEachScheme(page, async (colorScheme) => {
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
        }),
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
    "main .ofs-autonomy-tile, main .ofs-autonomy-card, main .ofs-day-chart-field, main .ofs-metric-card, main h2, main table, main tr, main .ofs-bar-rows > li, main .ofs-opening-row",
  );

it("in a window 390 wide the page scrolls down alone, and no two days under the chart meet", async () => {
  await on(stateAt("days-without"), async (page) => {
    await page.setViewportSize({ width: 390, height: 1800 });
    await page.locator(".ofs-day-chart").waitFor();
    await settled(page);
    expect(
      await page.evaluate<number>(
        "(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)(document.querySelector('main'))",
      ),
    ).toBe(0);
    const days = await boxesOf(page, "main .ofs-day-chart-times > span");
    expect(days.length).toBeGreaterThan(1);
    for (const [at, day] of days.slice(1).entries()) {
      const before = days[at];
      if (before === undefined) throw new Error("each day has one before it");
      expect(day.x).toBeGreaterThan(before.x + before.width);
    }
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
        await page.locator(".ofs-autonomy-tile").first().waitFor();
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
        const reviewer = page.getByRole("menuitemradio", { name: "Reviewer" });
        await reviewer.waitFor();
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-metrics-worker-menu-${colorScheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
        await reviewer.click();
        await expect
          .poll(() => page.locator("main").innerText())
          .toMatch(/of 121 tasks that ended/);
        await page.getByRole("button", { name: "Last 90 days" }).click();
        await page.getByRole("menuitemradio", { name: "All time" }).click();
        await page.getByRole("button", { name: "All time" }).waitFor();
        await expect
          .poll(() => page.locator("main").innerText())
          .toMatch(/of 121 tasks that ended/);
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
          .getByRole("button", { name: "About Done autonomously" })
          .focus();
        await page
          .getByRole("tooltip", { name: /nobody stepping in/ })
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

describe.each(["light", "dark"] as const)("the chart (%s)", (colorScheme) => {
  it("the arrow keys say the numbers of a day, and the card of an end is not cut off", async () => {
    await on(
      stateAt("better"),
      async (page) => {
        await page.setViewportSize({ width: 720, height: 1800 });
        // A window so narrow folds the sidebar, which moves the chart while it does.
        await settled(page);
        const field = page.locator(".ofs-day-chart-field");
        await field.focus();
        const card = page.locator(".ofs-day-chart-values");
        for (const key of ["ArrowRight", "ArrowRight"]) {
          await page.keyboard.press(key);
          await card.waitFor();
          const [chart] = await boxesOf(page, "main .ofs-day-chart");
          const [said] = await boxesOf(page, "main .ofs-day-chart-values");
          if (!chart || !said) throw new Error("the day says its numbers");
          expect(said.x).toBeGreaterThanOrEqual(chart.x);
          expect(said.x + said.width).toBeLessThanOrEqual(
            chart.x + chart.width,
          );
        }
        expect(await card.innerText()).toMatch(/done autonomously, 7-day/);
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-metrics-chart-day-${colorScheme}.png`),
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
      const finished = page.getByRole("region", { name: "Finished tasks" });
      await finished.waitFor();
      const link = finished.getByRole("link").first();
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
      await finished.getByRole("link").first().waitFor();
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
        const finished = page.getByRole("region", { name: "Finished tasks" });
        await finished.waitFor();
        await page.getByRole("table", { name: "Tasks by adapter" }).waitFor();
        // The page hears of changes once its stream is open.
        await live;
        await settled(page);
        const was = await boxes(page);
        // Four numbers, ten cards with their headings, a table, and their rows, at the least.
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
            const { total } = numbers;
            // Enough tasks for the page to have no note over its numbers, and a person needed once.
            total.tasks += 30;
            total.hands = { count: { value: 4, tasks: [] }, mean: 0.1 };
            total.handKinds = [{ name: "retried", value: 4, tasks: [] }];
            if (changed) {
              numbers.tasks += 1_000;
              total.tasks += 1_000;
              for (const measure of [
                total.completed,
                total.failed,
                total.hands.count,
                ...total.handKinds,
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
