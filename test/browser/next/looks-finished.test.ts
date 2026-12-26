/**
 * A task that failed and looks finished, in a real browser: its question on the task's page, wide
 * and narrow, its item in the Dashboard's Inbox and its row in the list of tasks, each in light
 * and in dark, where axe finds nothing. Every state of the task's page is drawn in `task.test.ts`; what is sent is in the page's own tests. Pictures go to
 * `test-output/ui-screenshots`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { boxOf, servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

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
  it.each(PAGES)(
    "%s at %o, in light and in dark: it says so, nothing is cut off, and axe finds nothing",
    async (state, size, words) => {
      await at(state, size, async (page) => {
        const several = page.getByRole("button", {
          name: /look finished$/,
        });
        if ((await several.count()) > 0) await several.click();
        await inEachScheme(page, async (colorScheme) => {
          expect(await page.locator("main").innerText()).toMatch(words);
          await settled(page);
          expect(await page.evaluate<string[]>(CUT)).toEqual([]);
          mkdirSync(SHOTS, { recursive: true });
          const name = `${state.replace("/", "-")}-${size.width}-${colorScheme}`;
          await page.screenshot({ path: join(SHOTS, `next-${name}.png`) });
          await page.evaluate(AXE);
          expect(await page.evaluate<string[]>(FINDS)).toEqual([]);
        });
      });
    },
  );
});

const round = (value: number) => Math.round(value);

describe("the question on the task's page, 1440 wide", () => {
  it("stands over the page's columns, with its answers at its right edge", async () => {
    await at("task/looks-finished", WIDE, async (page) => {
      const card = await boxOf(page, ".ofs-match");
      const answers = page.locator(".ofs-match-acts > .kit-button");
      const [no, yes] = [
        await answers.first().boundingBox(),
        await answers.last().boundingBox(),
      ];
      if (no === null || yes === null) throw new Error("no answers");
      expect(no.height).toBe(yes.height);
      expect(yes.x).toBeGreaterThanOrEqual(no.x + no.width);
      expect(yes.x + yes.width).toBeLessThanOrEqual(card.x + card.width);
      expect(no.x).toBeGreaterThan(card.x + card.width / 2);
      // The task begins under the question, at the same edge.
      const back = await boxOf(page, ".ofs-record-page-back");
      expect(back.y).toBeGreaterThanOrEqual(card.y + card.height);
      expect(round(back.x)).toBe(round(card.x));
    });
  });

  it("shows how much is there, and what is not in two lists of one width", async () => {
    await at("task/looks-finished", WIDE, async (page) => {
      const bar = await boxOf(page, ".ofs-match-share .ofs-share-bar");
      const fill = await boxOf(page, ".ofs-match-share .ofs-share-bar > *");
      expect(fill.width / bar.width).toBeCloseTo(41 / 42, 2);
      const lists = page.locator(".ofs-match-side");
      const [task, main] = [
        await lists.first().boundingBox(),
        await lists.last().boundingBox(),
      ];
      if (task === null || main === null) throw new Error("no lists");
      expect(round(task.width)).toBe(round(main.width));
      expect(main.x).toBeGreaterThanOrEqual(task.x + task.width);
      expect(task.height).toBe(main.height);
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
      const heights = await answers.evaluateAll((all) =>
        all.map((one) => one.getBoundingClientRect().height),
      );
      // The words of each are on one line: one is not higher than the other.
      expect(new Set(heights).size).toBe(1);
      const lists = page.locator(".ofs-match-side");
      const [task, main] = [
        await lists.first().boundingBox(),
        await lists.last().boundingBox(),
      ];
      if (task === null || main === null) throw new Error("no lists");
      expect(main.x).toBe(task.x);
      expect(main.y).toBeGreaterThanOrEqual(task.y + task.height);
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

  it("after an answer says so, with what comes next at the foot of the window", async () => {
    await at("task/looks-finished-several", PHONE, async (page) => {
      await page.getByRole("button", { name: "Yes, it's finished" }).click();
      await page.getByRole("heading", { name: "Resolved" }).waitFor();
      const bar = await boxOf(page, ".ofs-match-bar");
      expect(round(bar.y + bar.height)).toBe(PHONE.height);
    });
  });
});

describe("the item in the Inbox, 1440 wide", () => {
  it("one: its name over what was found, and the way to its question", async () => {
    await at("dashboard/looks-finished", WIDE, async (page) => {
      const item = await boxOf(page, ".ofs-match-item");
      const name = await boxOf(page, ".ofs-match-item-words > a");
      const facts = await boxOf(page, ".ofs-match-item-facts");
      expect(facts.x).toBe(name.x);
      expect(facts.y).toBeGreaterThan(name.y);
      const check = await boxOf(page, ".ofs-match-item > .kit-button");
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
      expect(round(list.y)).toBeGreaterThanOrEqual(round(item.y + item.height));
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
      expect(lines.length).toBeGreaterThan(1);
      for (const line of lines) expect(line).toEqual(lines[0]);
    });
  });
});
