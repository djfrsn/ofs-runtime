/**
 * The three numbers of the last 30 days on the Dashboard, in a real browser: nothing moves when they
 * come, the keyboard reaches each, and a factory's are those of its Metrics page. The states of the
 * page and its sizes are in `dashboard.test.ts`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { beforeAll, describe, expect, it } from "vitest";
import { writeSpendHome } from "../../ui/spend-home.js";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

/** The box of the bar, the page, every heading, card, line, link and row, and each number's place. */
const placesOf = (page: Page) =>
  page.evaluate<unknown[]>(
    `[...document.querySelectorAll('.shell-top, .shell-runner, main, main h2, main section, main hr, main a, .ofs-counts, .ofs-rows-one, .ofs-trend-number')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

describe("the numbers of the last 30 days", () => {
  it.each([
    ["a wide window", { width: 1332, height: 836 }],
    ["a narrow one", { width: 1000, height: 836 }],
    ["a phone", { width: 390, height: 844 }],
  ])(
    "in %s they may come long after the rest, and nothing moves when they do",
    async (_name, size) => {
      let answer: (() => void) | undefined;
      const waited = new Promise<void>((resolve) => {
        answer = resolve;
      });
      await on(
        `/${factory("storefront")}/dashboard`,
        async (page) => {
          await page.locator(".ofs-rows-link").first().waitFor();
          await expect
            .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
            .toMatch(/Live · updated/);
          await expect
            .poll(() => page.locator(".ofs-trend-numbers").count(), {
              timeout: 10_000,
            })
            .toBeGreaterThan(1);
          expect(await page.locator(".ofs-trend-number-value").count()).toBe(0);
          const was = await placesOf(page);
          answer?.();
          await page.locator(".ofs-trend-number-value").first().waitFor();
          await settled(page);
          expect(await placesOf(page)).toEqual(was);
        },
        {
          before: async (page) => {
            await page.setViewportSize(size);
            await page.route("**/api/headlines", async (route) => {
              await waited;
              await route.continue();
            });
          },
        },
      );
    },
  );

  it.each([
    ["light", 1332],
    ["dark", 1332],
    ["light", 390],
    ["dark", 390],
  ] as const)(
    "in %s, %i wide, each is reached by the keyboard and says what it counts; axe finds nothing",
    async (colorScheme, width) => {
      await on(
        "/workbench/shell?state=dashboard/one-of-each",
        async (page) => {
          await page.setViewportSize({ width, height: 844 });
          const bar = page.locator(".shell-top");
          const numbers = bar.locator(".ofs-trend-number");
          await expect.poll(() => numbers.count(), { timeout: 10_000 }).toBe(3);
          await settled(page);
          await numbers.first().focus();
          await page.keyboard.press("Tab");
          const second = numbers.nth(1);
          expect(
            await second.evaluate((e) => e.matches(":focus-visible")),
          ).toBe(true);
          expect(
            await page.evaluate<string>(
              "getComputedStyle(document.activeElement).outlineStyle",
            ),
          ).toBe("solid");
          await page
            .getByRole("tooltip")
            .getByText("PRs merged by the factory")
            .waitFor();
          await settled(page);
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(
              SHOTS,
              `next-dashboard-numbers-${width}-${colorScheme}.png`,
            ),
          });
          expect(await axeFinds(page)).toEqual([]);
        },
        { colorScheme },
      );
    },
  );
});

describe("over a home with real-shaped records", () => {
  let ledger = "";
  beforeAll(async () => {
    ({ factory: ledger } = await writeSpendHome(served()));
  }, 120_000);

  it("30 days: the factory's numbers on the Dashboard are those of its Metrics page", async () => {
    await on(`/${ledger}/dashboard`, async (page) => {
      const card = page
        .locator('main section[data-look="thing"]')
        .filter({ has: page.locator(`h3 a[href="/${ledger}/tasks"]`) });
      const numbers = card.locator(".ofs-trend-number-value");
      await expect.poll(() => numbers.count(), { timeout: 10_000 }).toBe(3);
      const [cost, shipped, time] = await numbers.allInnerTexts();
      // Two merges, one with a turn that reported no cost; the middle of three completed tasks.
      expect([cost, shipped, time]).toEqual(["≥ $2.73", "2", "2h 1m"]);
      const { origin } = new URL(page.url());
      await page.goto(`${origin}/${ledger}/metrics?tab=efficiency&range=30d`);
      const each = page.getByRole("group", {
        name: "Cost per merged PR",
        exact: true,
      });
      // The group is there before its number is, with "Loading" in the number's place.
      await expect
        .poll(async () => (await each.innerText()).split("\n"), {
          timeout: 10_000,
        })
        .toContain(cost);
      await page.goto(`${origin}/${ledger}/metrics?range=30d`);
      const times = page.getByRole("region", { name: "Time to completion" });
      await expect
        .poll(() => times.innerText(), { timeout: 10_000 })
        .toMatch(new RegExp(`Median\\s+${time}\\s`));
    });
  });
});
