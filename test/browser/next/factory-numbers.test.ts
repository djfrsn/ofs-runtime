// @module-tag ordinary
/**
 * The three numbers of a factory in the top bar of its pages, in a real browser: one line at every
 * width, nothing that moves when they come, none on a phone, and the way to a task beside them,
 * which gives way first. What they say: `app/src/shell/headlines.test.tsx`; the Dashboard's:
 * `dashboard-numbers.test.ts`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { beforeAll, describe, expect, it } from "vitest";
import type { HeadlinesResponse } from "../../../src/ui/server/api/headlines-types.js";
import { writeSpendHome } from "../../ui/spend-home.js";
import { SHOTS } from "../helpers.js";
import { taskId } from "./fixture.js";
import { boxOf, servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on, served, factory } = servedShell();
mkdirSync(SHOTS, { recursive: true });

const VALUES = ".shell-top-numbers .ofs-trend-number-value";
const LONG_TITLE =
  "Add wiki-link autocomplete to the editor, with the names of the notes that were opened last at the top of its list";
/** The page of a made-up task whose title is as long as they come. */
const LONG_TASK = "/workbench/shell?state=task/long-names";

/** They are asked for after the page has its answers, or has given one up after a second. */
const numbersCome = (page: Page) =>
  expect.poll(() => page.locator(VALUES).count(), { timeout: 10_000 }).toBe(3);

/** The box of every part of the bar and of the page's heading. */
const placesOf = (page: Page) =>
  page.evaluate<unknown[]>(
    `[...document.querySelectorAll('.shell-top, .shell-top > *, .shell-crumb, .ofs-trend-number, main, main h1')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { on: e.className, x, y, width, height };
    })`,
  );

/** What of the bar's parts is seen, and how far the last of them is from the bar's end. */
async function barOf(page: Page) {
  const bar = await boxOf(page, ".shell-top");
  const runner = await boxOf(page, ".shell-runner");
  const version = await boxOf(page, ".shell-version");
  const numbers = await boxOf(page, ".shell-top-numbers");
  const where = await boxOf(page, ".shell-where");
  return {
    height: bar.height,
    inside: version.x + version.width <= bar.x + bar.width,
    apart:
      where.x + where.width <= numbers.x &&
      numbers.x + numbers.width <= runner.x &&
      runner.x + runner.width <= version.x,
    lines: await page.locator(".shell-top-numbers svg:visible").count(),
    text: (await page.locator(".shell-top-numbers").innerText())
      .replaceAll(/\s+/g, " ")
      .trim(),
  };
}

/** What the server may say of a factory, from what it does say. */
const ANSWERS = new Map<string, (h: HeadlinesResponse) => HeadlinesResponse>([
  ["its own", (h) => h],
  [
    "long",
    (h) => ({
      ...h,
      factories: h.factories.map((one) => ({
        ...one,
        shipped: 1204,
        completed: 1300,
        mergedCost: {
          each: 12_345,
          cost: { ...one.mergedCost.cost, notReported: 2 },
        },
        medianMs: (12 * 24 + 14) * 3_600_000,
        days: one.days.map((_, at) => ({
          shipped: at,
          mergedCost: at,
          medianMs: at,
        })),
      })),
    }),
  ],
  ["none of it", (h) => ({ ...h, factories: [] })],
  [
    "nothing finished",
    (h) => ({
      ...h,
      factories: h.factories.map((one) => ({
        ...one,
        shipped: 0,
        completed: 0,
        mergedCost: { ...one.mergedCost, each: null },
        medianMs: null,
      })),
    }),
  ],
]);

describe("the numbers of a factory in the top bar", () => {
  it.each(
    [1400, 1240, 1100, 700].flatMap((width) =>
      [...ANSWERS.keys()].map((said) => [width, said] as const),
    ),
  )(
    "%i wide, the page is there before them, and nothing moves when they come: %s",
    async (width, said) => {
      let answer: (() => void) | undefined;
      const waited = new Promise<void>((resolve) => {
        answer = resolve;
      });
      const task = taskId(served(), "waiting");
      await on(
        `/${factory("storefront")}/tasks/${task}`,
        async (page) => {
          await page.locator(".ofs-question").first().waitFor();
          await page.locator(".shell-version").waitFor();
          await settled(page, { reading: true });
          expect(await page.locator(VALUES).count()).toBe(0);
          const was = await placesOf(page);
          answer?.();
          await numbersCome(page);
          await settled(page);
          expect(await placesOf(page)).toEqual(was);
          // Nor does what one says run out of its place.
          const over = await page
            .locator(".shell-top-numbers .ofs-trend-number-body")
            .evaluateAll((all) =>
              all.map((one) => one.scrollWidth - one.clientWidth),
            );
          expect(over).toEqual([0, 0, 0]);
        },
        {
          before: async (page) => {
            await page.setViewportSize({ width, height: 860 });
            await page.route("**/api/headlines", async (route) => {
              const response = await route.fetch();
              const json: HeadlinesResponse = await response.json();
              await waited;
              await route.fulfill({
                response,
                json: ANSWERS.get(said)?.(json) ?? json,
              });
            });
          },
        },
      );
    },
  );
});

describe("the bar of a factory at every width", () => {
  it.each([1220, 1219, 1100, 900, 899, 700, 640])(
    "%i wide the bar is one line, and the runner and the version stay in it",
    async (width) => {
      await on("/workbench/shell?state=numbers-long", async (page) => {
        await page.setViewportSize({ width, height: 860 });
        await numbersCome(page);
        await settled(page, { reading: true });
        const short = width < 1220;
        expect(await barOf(page)).toEqual({
          height: 60,
          inside: true,
          apart: true,
          lines: short ? 0 : 3,
          text: short
            ? "Cost per PR ≥ $12,345 Shipped 1,204 Median time 12d 14h"
            : "Cost per merged PR ≥ $12,345 30d Shipped 1,204 30d Median time to completion 12d 14h 30d",
        });
      });
    },
  );

  it.each([
    ["numbers-long", 640, false],
    ["numbers-long", 700, false],
    ["numbers-long", 859, false],
    ["numbers-long", 860, true],
    ["numbers-long", 900, true],
    ["paused", 900, false],
    ["paused", 1099, false],
  ])(
    "%s, %i wide with the sidebar opened by hand, the runner and the version stay in the bar",
    async (state, width, shown) => {
      await on(`/workbench/shell?state=${state}`, async (page) => {
        await page.setViewportSize({ width, height: 860 });
        await page.getByRole("button", { name: "Expand the sidebar" }).click();
        await numbersCome(page);
        await settled(page, { reading: true });
        expect(await page.locator(".shell-top-numbers").isVisible()).toBe(
          shown,
        );
        const bar = await boxOf(page, ".shell-top");
        const runner = await boxOf(page, ".shell-runner");
        const version = await boxOf(page, ".shell-version");
        expect(bar.height).toBe(60);
        expect(runner.x).toBeGreaterThanOrEqual(bar.x);
        expect(version.x + version.width).toBeLessThanOrEqual(
          bar.x + bar.width,
        );
      });
    },
  );

  it("in a small window that is paused the numbers give way to the runner and the version", async () => {
    await on("/workbench/shell?state=paused", async (page) => {
      await page.setViewportSize({ width: 700, height: 860 });
      await numbersCome(page);
      await settled(page, { reading: true });
      expect(await page.locator(".shell-top-numbers").isVisible()).toBe(false);
      const bar = await boxOf(page, ".shell-top");
      const version = await boxOf(page, ".shell-version");
      expect(bar.height).toBe(60);
      expect(version.x + version.width).toBeLessThan(bar.x + bar.width);
      expect(await page.locator(".shell-runner").innerText()).toBe(
        "Runner online",
      );
    });
  });

  it.each([1300, 1100, 900])(
    "%i wide, while the page is paused, all of it is in the bar",
    async (width) => {
      await on("/workbench/shell?state=paused", async (page) => {
        await page.setViewportSize({ width, height: 860 });
        await numbersCome(page);
        await settled(page, { reading: true });
        const bar = await barOf(page);
        expect([bar.height, bar.inside, bar.apart]).toEqual([60, true, true]);
      });
    },
  );

  it("on a phone there are none", async () => {
    await on(`/${factory("storefront")}/tasks`, async (page) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await numbersCome(page);
      await settled(page);
      expect(await page.locator(".shell-top-numbers").isVisible()).toBe(false);
      expect(
        await page.locator(".shell-top .ofs-trend-number:visible").count(),
      ).toBe(0);
    });
  });

  it.each(["light", "dark"] as const)(
    "in %s, a picture of a task's page at each width",
    async (colorScheme) => {
      await on(
        LONG_TASK,
        async (page) => {
          for (const width of [1400, 1100, 380]) {
            await page.setViewportSize({ width, height: 860 });
            await numbersCome(page);
            await settled(page);
            // The word for the list stays before the title, which alone is cut.
            const list = await boxOf(page, ".shell-crumb:first-child a");
            expect(list.width).toBeGreaterThan(25);
            await page.screenshot({
              path: join(SHOTS, `next-factory-${width}-${colorScheme}.png`),
            });
          }
        },
        { colorScheme },
      );
    },
  );
});

describe("the way to a task", () => {
  it("leaves the factory out, and a title that is cut is whole under the pointer and at the focus", async () => {
    await on(`/${factory("storefront")}/tasks`, async (page) => {
      const id = taskId(served(), "waiting");
      await page.route(`**/api/task/${id}`, async (route) => {
        const response = await route.fetch();
        const json = await response.json();
        json.task.name = LONG_TITLE;
        await route.fulfill({ response, json });
      });
      await page.locator(`.ofs-long-link[href$="/tasks/${id}"]`).click();
      const steps = page.locator(".shell-crumb");
      await expect
        .poll(() => steps.allInnerTexts())
        .toEqual(["Tasks", LONG_TITLE]);
      await settled(page);
      const title = steps.last().locator("span").first();
      const tip = page.getByRole("tooltip");
      await title.hover();
      await tip.waitFor();
      expect(await tip.innerText()).toBe(LONG_TITLE);
      await page.mouse.move(2, 400);
      await expect.poll(() => tip.count()).toBe(0);
      await steps.first().locator("a").focus();
      await page.keyboard.press("Tab");
      await tip.waitFor();
      expect(await tip.innerText()).toBe(LONG_TITLE);
      expect(await title.evaluate((e) => e.matches(":focus-visible"))).toBe(
        true,
      );
    });
  });
});

describe("over a home with real-shaped records", () => {
  let ledger = "";
  beforeAll(async () => {
    ({ factory: ledger } = await writeSpendHome(served()));
  }, 120_000);

  it("the numbers are those of the factory's card and of its Metrics page", async () => {
    await on(`/${ledger}/metrics?tab=efficiency&range=30d`, async (page) => {
      const values = page.locator(VALUES);
      await expect.poll(() => values.count()).toBe(3);
      const bar = await values.allInnerTexts();
      expect(bar).toEqual(["≥ $2.73", "2", "2h 1m"]);
      const each = page.getByRole("group", {
        name: "Cost per merged PR",
        exact: true,
      });
      await expect
        .poll(async () => (await each.innerText()).split("\n"))
        .toContain(bar[0]);
      const { origin } = new URL(page.url());
      await page.goto(`${origin}/${ledger}/dashboard`);
      const card = page
        .locator('main section[data-look="thing"]')
        .filter({ has: page.locator(`h3 a[href="/${ledger}/tasks"]`) })
        .locator(".ofs-trend-number-value");
      await expect.poll(() => card.count()).toBe(3);
      expect(await card.allInnerTexts()).toEqual(bar);
    });
  });
});
