/**
 * A task that failed and looks finished, in a real browser: its question on the task's page, wide
 * and narrow, its item in the Dashboard's Inbox and its row in the list of tasks, each at the
 * design's sizes, in light and in dark, where axe finds nothing. Every state of the task's page is
 * drawn in `task.test.ts`; what is sent is in the page's own tests. Pictures go to
 * `test-output/ui-screenshots`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { boxOf, servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

const WIDE = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
type Scheme = "light" | "dark";

/** A state in a window of that size, once it is drawn. */
const at = (
  state: string,
  size: typeof WIDE,
  body: (page: Page) => Promise<void>,
  colorScheme: Scheme = "light",
) =>
  on(
    `/workbench/shell?state=${state}`,
    async (page) => {
      await page.setViewportSize(size);
      await page.locator("main :is(h1, h2)").first().waitFor();
      await settled(page);
      await body(page);
    },
    { colorScheme },
  );

/**
 * Of each element whose text is wider than it is drawn, its name. The one that stands alone is left
 * out: its bar goes over the page's own padding.
 */
const CUT = `[document.documentElement, ...document.querySelectorAll("main, .ofs-match, .ofs-match *, .ofs-match-alone *, .ofs-match-done *, .ofs-match-rows, .ofs-match-rows *")]
  .filter((e) => e.scrollWidth - e.clientWidth > 1 && e.clientWidth > 1 && !e.matches(".kit-spoken, svg *, .ofs-match-list a"))
  .map((e) => e.className || e.tagName)`;

const FINDS =
  "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))";

const PAGES: [state: string, size: typeof WIDE, words: RegExp][] = [
  ["dashboard/looks-finished", WIDE, /7c03e9a on main has 98% of its lines/],
  ["dashboard/looks-finished", PHONE, /Is it finished\?/],
  ["dashboard/looks-finished-several", WIDE, /6 failed tasks look finished/],
  ["dashboard/looks-finished-several", PHONE, /6 failed tasks look finished/],
  ["dashboard/looks-finished-alone", WIDE, /2 failed tasks look finished/],
  ["tasks/looks-finished", WIDE, /Looks finished/],
  ["task/looks-finished", PHONE, /Is this task finished\?/],
  ["task/looks-finished-several", PHONE, /1 of 6/],
  ["task/looks-finished-long", PHONE, /29 more files differ/],
];

describe("each place it is said in", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(PAGES)(
      `%s at %o (${colorScheme}): it says so, nothing is cut off, and axe finds nothing`,
      async (state, size, words) => {
        await at(
          state,
          size,
          async (page) => {
            const several = page.getByRole("button", {
              name: /look finished$/,
            });
            if ((await several.count()) > 0) await several.click();
            expect(await page.locator("main").innerText()).toMatch(words);
            expect(await page.evaluate<string[]>(CUT)).toEqual([]);
            mkdirSync(SHOTS, { recursive: true });
            const name = `${state.replace("/", "-")}-${size.width}-${colorScheme}`;
            await page.screenshot({ path: join(SHOTS, `next-${name}.png`) });
            await page.evaluate(AXE);
            expect(await page.evaluate<string[]>(FINDS)).toEqual([]);
          },
          colorScheme,
        );
      },
    );
});

const round = (value: number) => Math.round(value);

describe("the question on the task's page, 1440 wide, at the design's sizes", () => {
  it("stands over both columns, with its answers at its right edge", async () => {
    await at("task/looks-finished", WIDE, async (page) => {
      const main = await boxOf(page, "main");
      const card = await boxOf(page, ".ofs-match");
      expect([round(card.x), round(card.width)]).toEqual([306, 1103]);
      expect(round(card.y - main.y)).toBe(24);
      const tile = await boxOf(page, ".ofs-match-tile");
      expect([tile.width, tile.height]).toEqual([30, 30]);
      const parts = await boxOf(page, ".ofs-match-body");
      expect(round(parts.x - card.x)).toBe(63);
      const answers = page.locator(".ofs-match-acts > .kit-button");
      const [no, yes] = [
        await answers.first().boundingBox(),
        await answers.last().boundingBox(),
      ];
      if (no === null || yes === null) throw new Error("no answers");
      expect([no.height, yes.height]).toEqual([36, 36]);
      expect(round(yes.x - no.x - no.width)).toBe(8);
      expect(round(card.x + card.width - yes.x - yes.width)).toBe(21);
      // The task begins 28 under the question; its name and its columns are where they always are.
      const back = await boxOf(page, ".ofs-record-page-back");
      expect(round(back.y - card.y - card.height)).toBeGreaterThanOrEqual(28);
      expect(round(back.x)).toBe(306);
    });
  });

  it("shows how much is there, and what is not in two lists of one width", async () => {
    await at("task/looks-finished", WIDE, async (page) => {
      const bar = await boxOf(page, ".ofs-match-share .ofs-share-bar");
      const fill = await boxOf(page, ".ofs-match-share .ofs-share-bar > *");
      expect(bar.height).toBe(8);
      expect(fill.width / bar.width).toBeCloseTo(41 / 42, 2);
      const lists = page.locator(".ofs-match-side");
      const [task, main] = [
        await lists.first().boundingBox(),
        await lists.last().boundingBox(),
      ];
      if (task === null || main === null) throw new Error("no lists");
      expect(round(task.width)).toBe(round(main.width));
      expect(round(main.x - task.x - task.width)).toBe(12);
      expect(task.height).toBe(main.height);
      const row = await boxOf(page, ".ofs-match-side:first-child code");
      expect(round(row.x - task.x)).toBe(51);
    });
  });
});

describe("the question alone, 390 wide", () => {
  it("comes before the task, with its answers at the foot of the window however long it is", async () => {
    await at("task/looks-finished", PHONE, async (page) => {
      expect(await page.locator(".ofs-record-page").count()).toBe(0);
      const bar = await boxOf(page, ".ofs-match-bar");
      expect(round(bar.y + bar.height)).toBe(PHONE.height);
      expect(round(bar.x + bar.width)).toBe(PHONE.width);
      const answers = page.locator(".ofs-match-bar .kit-button");
      const boxes = await answers.evaluateAll((all) =>
        all.map((one) => one.getBoundingClientRect().height),
      );
      // As high as the design's, and no higher: the words of each are on one line.
      expect(boxes).toEqual([50, 50]);
      const lists = page.locator(".ofs-match-side");
      const [task, main] = [
        await lists.first().boundingBox(),
        await lists.last().boundingBox(),
      ];
      if (task === null || main === null) throw new Error("no lists");
      expect(main.x).toBe(task.x);
      expect(round(main.y - task.y - task.height)).toBe(12);
    });
  });

  it("past it, the task's message box is in sight under the line that leads back", async () => {
    const size = { width: 390, height: 1200 };
    await at("task/looks-finished", size, async (page) => {
      await page.getByRole("button", { name: "Open the task" }).click();
      await page.locator(".ofs-match-more").waitFor();
      await settled(page);
      const area = await boxOf(page, ".shell-page");
      const box = await boxOf(page, ".ofs-composer");
      expect(box.y + box.height).toBeLessThanOrEqual(area.y + area.height);
    });
  });

  it("after an answer says so in the middle, and offers the task and the next one", async () => {
    await at("task/looks-finished-several", PHONE, async (page) => {
      await page.getByRole("button", { name: "Yes, it's finished" }).click();
      await page.getByRole("heading", { name: "Resolved" }).waitFor();
      const tile = await boxOf(page, ".ofs-match-done-tile");
      expect([tile.width, tile.height]).toEqual([64, 64]);
      const bar = await boxOf(page, ".ofs-match-bar");
      expect(round(bar.y + bar.height)).toBe(PHONE.height);
      expect(await page.getByRole("link", { name: "Next" }).count()).toBe(1);
    });
  });
});

describe("the item in the Inbox, 1440 wide, at the design's sizes", () => {
  it("one: its name over what was found, and the way to its question", async () => {
    await at("dashboard/looks-finished", WIDE, async (page) => {
      const item = await boxOf(page, ".ofs-match-item");
      // The name has its ticket under it.
      expect(round(item.height)).toBe(70);
      const name = await boxOf(page, ".ofs-match-item-words > a");
      const facts = await boxOf(page, ".ofs-match-item-facts");
      expect(facts.x).toBe(name.x);
      expect(round(name.x - item.x)).toBe(36);
      const check = await boxOf(page, ".ofs-match-item > .kit-button");
      expect(check.height).toBe(36);
      const row = await boxOf(page, ".ofs-rows");
      const other = await page
        .getByRole("button", { name: /^Review gate/ })
        .boundingBox();
      if (other === null) throw new Error("no other row");
      // The buttons of all the rows end at one edge.
      expect(round(check.x + check.width)).toBe(round(other.x + other.width));
      // Under the rest of what waits, in the same card.
      expect(item.y).toBeGreaterThanOrEqual(row.y + row.height);
    });
  });

  it("several: a list under it, each part of a line under that of the line before", async () => {
    await at("dashboard/looks-finished-several", WIDE, async (page) => {
      await page
        .getByRole("button", { name: "6 failed tasks look finished" })
        .click();
      const item = await boxOf(page, ".ofs-match-item");
      const list = await boxOf(page, ".ofs-match-list");
      expect(round(list.y - item.y - item.height)).toBe(0);
      const lines = await page
        .locator(".ofs-match-list > li")
        .evaluateAll((all) =>
          all.map((line) => {
            const box = line.getBoundingClientRect();
            const parts = [...line.children].map((part) =>
              Math.round(part.getBoundingClientRect().x - box.x),
            );
            return { height: Math.round(box.height), parts };
          }),
        );
      expect(lines).toHaveLength(6);
      for (const line of lines) {
        expect(line.parts).toEqual(lines[0]?.parts);
        expect(Math.abs(line.height - 56)).toBeLessThanOrEqual(1);
      }
      const bar = await boxOf(
        page,
        ".ofs-match-list li:first-child .ofs-share-bar",
      );
      expect([bar.width, bar.height]).toEqual([60, 6]);
    });
  });

  it("the way through them begins with the most alike", async () => {
    await at("dashboard/looks-finished-several", WIDE, async (page) => {
      const href = await page
        .getByRole("link", { name: "Check one by one" })
        .getAttribute("href");
      expect(href).toMatch(/\/tasks\/t-look1$/);
    });
  });
});
