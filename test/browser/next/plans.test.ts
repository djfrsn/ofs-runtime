// @module-tag ordinary
/**
 * The plans of a factory in a real browser: the list and the Dashboard's row, wide and on a phone,
 * in light and in dark, where nothing is cut off and axe finds nothing; and the name of a version
 * under the pointer and with the keyboard. What they say: `app/src/plans/plans.test.tsx`. Pictures
 * go to `test-output/ui-screenshots`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { expectClean, SHOTS, watchedPage } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);
const FINDS =
  "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))";

const { on, factory, served } = servedShell();

const WIDE = { width: 1440, height: 1100 };
const PHONE = { width: 390, height: 844 };

/** What is on its way for good in a state that is loading is not waited for. */
const rest = (page: Page, state: string) =>
  settled(page, { reading: state.endsWith("-loading") });

const at = (
  state: string,
  size: typeof WIDE,
  body: (page: Page) => Promise<void>,
  colorScheme: "light" | "dark" = "light",
) =>
  on(
    `/workbench/shell?state=${state}`,
    async (page) => {
      await page.setViewportSize(size);
      await page.locator("main h1").waitFor();
      await rest(page, state);
      await body(page);
    },
    { colorScheme },
  );

/** What is wider than its place; more lanes than fit scroll in theirs. A name that ends in an ellipsis has its whole text in its title. */
const CUT = `[document.documentElement, ...document.querySelectorAll("main, .ofs-plans, .ofs-plans *, .ofs-plans-way, .ofs-plans-way *")]
  .filter((e) => e.scrollWidth - e.clientWidth > 1 && e.clientWidth > 1 && !e.matches(".kit-spoken, svg *, [title], .ofs-queue-lanes, .ofs-queue-grid"))
  .map((e) => e.getAttribute("class") || e.tagName)`;

const STATES = [
  "tasks/plans",
  "tasks/plans-queue",
  "tasks/plans-queue-empty",
  "tasks/plans-queue-stopped",
  "tasks/plans-queue-unread",
  "tasks/queue-board",
  "tasks/queue-paused",
  "tasks/queue-stopped",
  "tasks/queue-reserved",
  "tasks/queue-pool",
  "tasks/queue-empty",
  "tasks/queue-many-lanes",
  "tasks/queue-read-only",
  "tasks/queue-long-names",
  "tasks/plans-none",
  "tasks/plans-unread",
  "tasks/plans-long-names",
  "tasks/plans-loading",
  "dashboard/plan",
  "dashboard/plan-long-names",
  "dashboard/plan-unread",
  "dashboard/plan-loading",
];

/** Opens every row that opens; what opens a dialog is none. */
async function openAll(page: Page, state: string): Promise<void> {
  const closed = page.locator(
    "main .ofs-plans button[aria-expanded=false]:not([aria-haspopup])",
  );
  while ((await closed.count()) > 0) await closed.first().click();
  await page.mouse.move(0, 0);
  await rest(page, state);
}

describe("AC7: each state of the plans", () => {
  it.each(STATES)(
    "%s, wide and on a phone, in light and in dark: nothing is cut off, the page does not scroll sideways, and axe finds nothing",
    async (state) => {
      await at(state, WIDE, async (page) => {
        for (const size of [WIDE, PHONE]) {
          await page.setViewportSize(size);
          await rest(page, state);
          await openAll(page, state);
          await inEachScheme(page, async (colorScheme) => {
            await rest(page, state);
            mkdirSync(SHOTS, { recursive: true });
            const name = `${state.replace("/", "-")}-${size.width}-${colorScheme}`;
            await page.screenshot({ path: join(SHOTS, `next-${name}.png`) });
            expect(await page.evaluate<string[]>(CUT)).toEqual([]);
            await page.evaluate(AXE);
            expect(await page.evaluate<string[]>(FINDS)).toEqual([]);
          });
        }
      });
    },
  );
});

it("AC3: a tag says its name under the pointer, and while its row has the keyboard's focus", async () => {
  await at("tasks/plans", WIDE, async (page) => {
    const tip = page.locator(".ofs-plans-tip", { hasText: "Major version" });
    expect(await tip.isVisible()).toBe(false);
    await page.getByRole("img", { name: "Major version" }).hover();
    await expect.poll(() => tip.isVisible()).toBe(true);
    await page.mouse.move(0, 0);
    await expect.poll(() => tip.isVisible()).toBe(false);
    await page
      .getByRole("button", { name: /The same notes on every device/ })
      .focus();
    await page.keyboard.press("Tab");
    await expect.poll(() => tip.isVisible()).toBe(true);
  });
});

/** The row that has the focus, once it stands in the window, and that it is marked. */
const broughtTo = (page: Page) =>
  page.evaluate<string>(`(() => {
    const row = document.activeElement;
    const { top, bottom } = row.getBoundingClientRect();
    const seen = top >= 0 && bottom <= innerHeight;
    return [row.dataset.at, row.dataset.key, row.dataset.marked, seen].join(" ");
  })()`);

const opacityOf = (page: Page, selector: string) =>
  page.evaluate<string>(
    `getComputedStyle(document.querySelector("${selector}")).opacity`,
  );

for (const colorScheme of ["light", "dark"] as const)
  it(`the queue leads to the plan and back, by the keyboard and by touch (${colorScheme})`, async () => {
    mkdirSync(SHOTS, { recursive: true });
    const reads = async (page: Page) => {
      await page.mouse.move(0, 0);
      const { width } = page.viewportSize() ?? WIDE;
      const [place] = (await broughtTo(page)).split(" ");
      const name = `next-tasks-plans-to-${place}-${width}-${colorScheme}.png`;
      await page.screenshot({ path: join(SHOTS, name) });
      await page.evaluate(AXE);
      expect(await page.evaluate<string[]>(FINDS)).toEqual([]);
    };
    for (const size of [WIDE, PHONE])
      await at(
        "tasks/plans-queue",
        size,
        async (page) => {
          await page.getByRole("button", { name: "5 more" }).click();
          const toPlan = page.getByRole("button", {
            name: "Show Add to the dictionary in the plan",
          });
          await toPlan.focus();
          await expect.poll(() => opacityOf(page, ":focus")).toBe("1");
          await page.keyboard.press("Enter");
          await expect
            .poll(() => broughtTo(page))
            .toBe("plan X-typo-2 true true");
          await reads(page);
          await page.getByRole("button", { name: "Show fewer" }).click();
          await page
            .getByRole("button", {
              name: "Show Add to the dictionary in Queue",
            })
            .click();
          await expect
            .poll(() => broughtTo(page))
            .toBe("queue X-typo-2 true true");
          // The yellow of a row that needs the person gives way to the mark.
          await page
            .getByRole("button", { name: "Show Match note tags in Queue" })
            .click();
          await expect
            .poll(() => broughtTo(page))
            .toBe("queue X-tags true true");
          const fills = await page.evaluate<string[]>(
            `["X-tags", "words"].map((key) => getComputedStyle(document.querySelector('[data-at="queue"][data-key="' + key + '"]')).backgroundColor)`,
          );
          expect(new Set(fills).size).toBe(2);
          await reads(page);
        },
        colorScheme,
      );
  });

it("on a phone the lanes stand under each other, and each way is as large as a finger", async () => {
  await at("tasks/plans-queue-four", PHONE, async (page) => {
    const boxes = (selector: string) =>
      page.locator(selector).evaluateAll((all) =>
        all.map((one) => {
          const { left, top, width, height } = one.getBoundingClientRect();
          return { left, top, width, height };
        }),
      );
    const lanes = await boxes(".ofs-plans-lane");
    expect(new Set(lanes.map(({ left }) => left)).size).toBe(1);
    expect(lanes.map(({ top }) => top)).toEqual(
      lanes.map(({ top }) => top).toSorted((a, b) => a - b),
    );
    const ways = await boxes(".ofs-plans-jump");
    expect(ways.length).toBeGreaterThan(12);
    for (const { width, height } of ways)
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    expect(await opacityOf(page, ".ofs-plans-jump")).toBe("1");
  });
});

it("AC8: a press on a narrow lent slot beside a line is the slot's, and one on the line is the line's", async () => {
  const s = served();
  const w = await watchedPage(s);
  try {
    await w.page.setViewportSize(PHONE);
    await w.page.goto(`${s.base}/workbench?section=slots-bar`);
    const bar = w.page
      .getByRole("group", { name: "Many slots, a lent one beside a line" })
      .first();
    const slot = bar.locator(".ofs-slots-cell[data-is=lent]");
    await slot.scrollIntoViewIfNeeded();
    // Who answers a press at each pixel over the slot, and in the middle of each line.
    const answers = await w.page.evaluate<{
      width: number;
      slot: string[];
      lines: string[];
    }>(`(() => {
      const group = document.querySelector('[aria-label="Many slots, a lent one beside a line"]');
      const at = (x, y) =>
        document.elementFromPoint(x, y)?.closest(".ofs-slots-cell, .ofs-slots-line")?.className;
      const { left, width, top, height } = group.querySelector("[data-is=lent]").getBoundingClientRect();
      const over = Array.from({ length: Math.floor(width) }, (_, x) => at(left + x + 0.5, top + height / 2));
      const lines = [...group.querySelectorAll(".ofs-slots-line")].map((one) => {
        const box = one.getBoundingClientRect();
        return at(box.x + box.width / 2, box.y + box.height / 2);
      });
      return { width, slot: [...new Set(over)], lines };
    })()`);
    // As narrow as what a line lies over: else the case is not this one.
    expect(answers.width).toBeLessThan(12);
    expect(answers.slot).toEqual(["ofs-slots-cell"]);
    expect(answers.lines).toEqual(["ofs-slots-line", "ofs-slots-line"]);
    await slot.click();
    await w.page.getByRole("tooltip").getByText("Lent to Main").waitFor();
    mkdirSync(SHOTS, { recursive: true });
    await w.page.screenshot({ path: join(SHOTS, "next-slots-lent-390.png") });
    await expectClean(w);
  } finally {
    await w.context.close();
  }
});

it("AC4: a factory of the served home that keeps no plans has no tab Plans and no row", async () => {
  await on(`/${factory("storefront")}/tasks`, async (page) => {
    await page.locator(".ofs-long-link").first().waitFor();
    await settled(page);
    const tabs = page.locator(".ofs-plans-tabs a");
    expect((await tabs.allTextContents()).map((name) => name.trim())).toEqual([
      "Tasks",
      "Drafts",
    ]);
  });
  await on(`/${factory("storefront")}/dashboard`, async (page) => {
    await settled(page);
    expect(await page.locator(".ofs-plans-way").count()).toBe(0);
  });
});
