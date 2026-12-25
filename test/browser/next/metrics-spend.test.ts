/**
 * The Spend and the Efficiency tabs of Metrics in a real browser: each state of them over the
 * made-up server, in light and in dark, where axe finds nothing; their sizes in the design's
 * window; a week of the plot under the pointer; and over the fixture home, the tab kept in the
 * address, the tab the page opens on, and numbers that change over the live stream, which move
 * nothing. Every test ends by checking that the policy was not violated and that every request was
 * a GET (`shell-support.ts`). Each state is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { SpendResponse } from "../../../src/ui/server/api/spend-types.js";
import { appendError, taskId } from "./fixture.js";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["spend", /Reported spend\s+≥ \$505\s+↓\s+down\s+11% vs previous 90 days/],
  ["spend-all-time", /Reported spend\s+≥ \$505\s+plus ~\$19\.24/],
  ["spend-whole", /Reported spend\s+\$505\s+↓/],
  ["spend-alias", /opus[^\n]*\n\s*version not recorded/],
  ["spend-nothing", /No turn returned in this range\./],
  ["spend-long-names", /≥ \$1,234,568/],
  ["spend-loading", /Reported spend\s+Loading/],
  [
    "efficiency",
    /Cost per merged PR\s+≥ \$5\.00\s+↓\s+down\s+11% vs previous 90 days/,
  ],
  ["efficiency-one-worker", /Worker\s*·\s*reviewer/],
  [
    "efficiency-no-merge",
    /Cost per merged PR\s+Not recorded\s+No merge recorded/,
  ],
  ["efficiency-nothing", /No task that finished in this range has a cost\./],
  [
    "efficiency-long-names",
    /implementation-checkpoint-implementation-checkpoint-/,
  ],
  ["efficiency-unreadable", /written by a newer version of the runtime/],
  ["efficiency-unavailable", /The control room's server does not answer/],
];

const stateAt = (state: string) => `/workbench/shell?state=metrics/${state}`;

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

describe("every state of the Spend and the Efficiency tabs", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (state, words) => {
      await on(stateAt(state), (page) =>
        inEachScheme(page, async (colorScheme) => {
          // High enough to see the whole page in the picture.
          await page.setViewportSize({ width: 1280, height: 1800 });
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
    "main .ofs-kpi, main .ofs-metric-card, main h2, main table, main tr, main .ofs-amount-rows > li",
  );

const rounded = (boxesOfIt: Box[], key: keyof Box) =>
  boxesOfIt.map((box) => Math.round(box[key]));

describe("the boards' sizes, in a window 1440 wide", () => {
  it("Efficiency: the board's three numbers in one row and two more under them, no line cut; the plot 200 high over the whole width; two cards of bars; the table's columns", async () => {
    await on(stateAt("efficiency"), async (page) => {
      await page.setViewportSize({ width: 1440, height: 1800 });
      await page
        .getByRole("group", { name: "Cost per merged PR", exact: true })
        .waitFor();
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, "next-metrics-efficiency-1440.png"),
      });
      const kpis = await boxesOf(page, "main .ofs-kpi");
      expect(kpis.length).toBe(5);
      for (const row of [kpis.slice(0, 3), kpis.slice(3)]) {
        expect(new Set(rounded(row, "height")).size).toBe(1);
        expect(new Set(rounded(row, "y")).size).toBe(1);
      }
      expect(rounded(kpis, "width")).toEqual([357, 357, 357, 544, 544]);
      const cut = await page.evaluate<string[]>(
        "[...document.querySelectorAll('main .ofs-kpi-note, main .ofs-kpi-label > span:first-child')].filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)",
      );
      expect(cut).toEqual([]);
      const cards = await boxesOf(page, "main .ofs-metric-card");
      expect(rounded(cards, "width")).toEqual([1103, 544, 544, 1103]);
      expect(cards[1]?.y).toBe(cards[2]?.y);
      expect(cards[1]?.height).toBe(cards[2]?.height);
      // The plot is the board's 200 high, and a row of bars 32 with 4 between.
      const [field] = await boxesOf(page, "main .ofs-trend-field");
      expect(field?.height).toBe(200);
      const rows = await boxesOf(page, "main .ofs-amount-rows > li");
      expect(rows[0]?.height).toBe(32);
      expect((rows[1]?.y ?? 0) - (rows[0]?.y ?? 0)).toBe(36);
      const tracks = await boxesOf(page, "main .ofs-amount-track");
      expect(new Set(rounded(tracks, "height"))).toEqual(new Set([8]));
      // The table's columns keep the board's shares, 30, 24, 16, 18 and 12 in a hundred, which
      // with the cells' own padding are drawn there as they are here.
      const heads = await boxesOf(page, "main .ofs-figure-table th");
      const whole = heads.reduce((sum, { width }) => sum + width, 0);
      expect(
        heads.map(({ width }) => Math.round((width / whole) * 100)),
      ).toEqual([29, 24, 16, 18, 13]);
      const lines = await boxesOf(page, "main .ofs-figure-table tbody tr");
      expect((lines[1]?.y ?? 0) - (lines[0]?.y ?? 0)).toBe(49);
    });
  });

  it("Spend: three numbers in a row; the weeks 180 high beside the models, divided as the board divides them", async () => {
    await on(stateAt("spend"), async (page) => {
      await page.setViewportSize({ width: 1440, height: 1200 });
      await page
        .getByRole("group", { name: "Reported spend", exact: true })
        .waitFor();
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, "next-metrics-spend-1440.png"),
      });
      const kpis = await boxesOf(page, "main .ofs-kpi");
      expect(rounded(kpis, "width")).toEqual([357, 357, 357]);
      const cards = await boxesOf(page, "main .ofs-metric-card");
      // 520 and 360 of the row, and what is left of it shared evenly: 623.5 and 463.5.
      expect(rounded(cards, "width")).toEqual([624, 464]);
      expect(cards[0]?.y).toBe(cards[1]?.y);
      expect(cards[0]?.height).toBe(cards[1]?.height);
      const [field] = await boxesOf(page, "main .ofs-trend-field");
      expect(field?.height).toBe(180);
    });
  });

  it("Spend: that a model's version is not recorded is written whole, in a narrow window too", async () => {
    await on(stateAt("spend-alias"), async (page) => {
      for (const width of [1440, 1280, 1024, 390]) {
        await page.setViewportSize({ width, height: 1200 });
        await page.locator("main .ofs-amount-under").first().waitFor();
        await settled(page);
        // How far the words pass the box that would cut them off, across and down.
        const cut = await page.evaluate<number[]>(
          `[...document.querySelectorAll('main .ofs-amount-under')].map((e) => {
            const words = document.createRange();
            words.selectNodeContents(e);
            const inner = words.getBoundingClientRect();
            const outer = e.parentElement.getBoundingClientRect();
            return Math.max(inner.right - outer.right, inner.bottom - outer.bottom);
          })`,
        );
        expect(cut).toHaveLength(2);
        expect(Math.max(...cut), `${width} wide`).toBeLessThan(1);
      }
    });
  });
});

describe.each(["light", "dark"] as const)("by hand (%s)", (colorScheme) => {
  it("a week under the pointer says its amount and how many merged; the parts that are not built say so", async () => {
    await on(
      stateAt("efficiency"),
      async (page) => {
        await page.setViewportSize({ width: 1440, height: 1500 });
        const plot = page.locator("main .ofs-trend-field").first();
        await plot.waitFor();
        await settled(page);
        const box = await plot.boundingBox();
        if (box === null) throw new Error("the plot is drawn");
        await page.mouse.move(box.x + box.width * 0.667, box.y + 60);
        await expect
          .poll(() => page.locator("main").innerText())
          .toMatch(/Week of Dec 15[\s\S]*≥ \$4\.26[\s\S]*Merged PRs\s+9/);
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-metrics-efficiency-week-${colorScheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
        await page.mouse.move(0, 0);
        await page
          .getByRole("button", { name: /Tokens\s*Tools\s*Compute/ })
          .focus();
        await page.getByRole("tooltip", { name: "Not built yet" }).waitFor();
        // The bar of a row's parts, off as its legend is.
        const bar = page
          .getByRole("button", {
            name: "The shares of tokens, tools and compute in the cost",
          })
          .first();
        await bar.focus();
        expect(await bar.getAttribute("aria-disabled")).toBe("true");
        await page
          .getByRole("tooltip", { name: "Not built yet" })
          .last()
          .waitFor();
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-metrics-efficiency-off-${colorScheme}.png`),
        });
      },
      { colorScheme },
    );
  });
});

describe("over the fixture home", () => {
  it("opens on Reliability; a tab is a step in the address that Back undoes, and keeps the range", async () => {
    await on(`/${factory("storefront")}/metrics?range=all`, async (page) => {
      await page.getByRole("region", { name: "Finished tasks" }).waitFor();
      expect(await page.getByRole("tab", { selected: true }).innerText()).toBe(
        "Reliability",
      );
      await page.getByRole("tab", { name: "Efficiency" }).click();
      await page
        .getByRole("group", { name: "Cost per completed task" })
        .waitFor();
      expect(new URL(page.url()).search).toBe("?range=all&tab=efficiency");
      // The fixture's factory has no landing stage: no merge is recorded, and none is made up.
      await expect
        .poll(() =>
          page
            .getByRole("group", { name: "Cost per merged PR", exact: true })
            .innerText(),
        )
        .toMatch(/Not recorded\s+No merge recorded/);
      // What its completed tasks cost is on record.
      await expect
        .poll(() =>
          page
            .getByRole("group", { name: "Cost per completed task" })
            .innerText(),
        )
        .toMatch(/\$\d+\.\d\d/);
      // A task of the table leads to its page.
      const row = page
        .getByRole("table", { name: "Most expensive tasks" })
        .getByRole("link")
        .first();
      expect(await row.getAttribute("href")).toMatch(
        new RegExp(`^/${factory("storefront")}/tasks/t-`),
      );
      await page.getByRole("tab", { name: "Spend" }).click();
      await page
        .getByRole("group", { name: "Reported spend", exact: true })
        .waitFor();
      expect(new URL(page.url()).search).toBe("?range=all&tab=spend");
      await expect
        .poll(() =>
          page
            .getByRole("group", { name: "Reported spend", exact: true })
            .innerText(),
        )
        .toMatch(/\$\d/);
      await page.goBack();
      await page
        .getByRole("group", { name: "Cost per completed task" })
        .waitFor();
      await page.goBack();
      await page.getByRole("region", { name: "Finished tasks" }).waitFor();
      expect(new URL(page.url()).search).toBe("?range=all");
    });
  });

  it("numbers that change over the live stream move no card, no heading, no table and no row", async () => {
    let changed = false;
    let live: Promise<unknown> = Promise.resolve();
    await on(
      `/${factory("storefront")}/metrics?range=all&tab=efficiency`,
      async (page) => {
        const completed = page.getByRole("group", {
          name: "Cost per completed task",
        });
        await completed.waitFor();
        await page
          .getByRole("table", { name: "Most expensive tasks" })
          .waitFor();
        // The page hears of changes once its stream is open.
        await live;
        await settled(page);
        const was = await boxes(page);
        expect(was.length).toBeGreaterThan(12);
        const text = await completed.innerText();
        changed = true;
        appendError(served(), taskId(served(), "waiting"), "something new");
        await expect.poll(() => completed.innerText()).toMatch(/\$1,2\d\d/);
        expect(await completed.innerText()).not.toBe(text);
        expect(await boxes(page)).toEqual(was);
      },
      {
        before: async (page) => {
          live = page.waitForResponse((response) =>
            response.url().includes("/api/live"),
          );
          await page.route("**/api/spend?*", async (route) => {
            const response = await route.fetch();
            const spend: SpendResponse = await response.json();
            if (changed) {
              spend.completed.each = (spend.completed.each ?? 0) + 1_234;
              for (const row of spend.expensive)
                row.cost.usd = (row.cost.usd ?? 0) + 1_000;
            }
            await route.fulfill({ response, json: spend });
          });
        },
      },
    );
  });
});
