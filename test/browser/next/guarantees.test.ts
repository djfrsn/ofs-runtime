/**
 * What became of an application's guarantees, in a real browser: on the page of a task, wide and
 * narrow, and in the row of the list, at the design's sizes, in light and in dark, where axe finds
 * nothing and nothing is cut off. That every state of the task's page is drawn is `task.test.ts`'s;
 * what the words mean is in the page's own tests. Pictures go to `test-output/ui-screenshots`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { boxOf, openEarlier, servedShell } from "./shell-support.js";
import { inEachScheme, settled, style } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

const WIDE = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

/** A state in a window of that size, once it is drawn; a task's with its earlier stages opened. */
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
      if (state.startsWith("task/")) await openEarlier(page);
      await page
        .locator(".ofs-guarantees, .ofs-guarantees-pill")
        .first()
        .waitFor();
      await settled(page);
      await body(page);
    },
    { colorScheme },
  );

/**
 * What is wider than the window or the page, and each text of the card or of a pill that goes past
 * the box it is in, or is cut by it. A button's room for a finger may go past its line.
 */
const CUT = `[
  ...[document.documentElement, document.querySelector("main")]
    .filter((e) => e.scrollWidth > e.clientWidth)
    .map((e) => e.tagName),
  ...[...document.querySelectorAll(".ofs-guarantees, .ofs-guarantees-pill")].flatMap((part) => {
    const out = [];
    const texts = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
    for (let text; (text = texts.nextNode()); ) {
      const range = document.createRange();
      range.selectNodeContents(text);
      const drawn = range.getBoundingClientRect();
      const box = text.parentElement.closest("td, th, p, div, li, .kit-pill").getBoundingClientRect();
      if (text.parentElement.closest(".kit-spoken") || drawn.width === 0) continue;
      if (drawn.left < box.left - 1 || drawn.right > box.right + 1) out.push(text.data);
    }
    return out;
  }),
]`;

/** Of the words on a scale, the pairs that lie over each other. */
const OVER = `[...document.querySelectorAll(".ofs-guarantee-scale")].flatMap((scale) => {
  const words = [...scale.querySelectorAll("span")].map((e) => [e.textContent, e.getBoundingClientRect()]);
  return words.flatMap(([a, p], i) => words.slice(i + 1)
    .filter(([, q]) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom)
    .map(([b]) => a + " / " + b));
})`;

const FINDS =
  "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))";

const PAGES: [state: string, size: typeof WIDE, words: RegExp][] = [
  ["task/guarantees-kept", WIDE, /6 guarantees kept/],
  ["task/guarantees-kept", PHONE, /6 guarantees kept/],
  ["task/guarantees-broken", WIDE, /Broke · 10\sms over/],
  ["task/guarantees-broken", PHONE, /1 broke · 5 kept/],
  ["task/guarantees-limit", WIDE, /at the gate visit-limit, below/],
  ["task/guarantees-unmeasured", WIDE, /No number came back/],
  ["task/guarantees-nothing", WIDE, /must have the key 'says'/],
  ["task/guarantees-nothing", PHONE, /must have the key 'says'/],
  ["task/guarantees-long", WIDE, /765,432\.75 under/],
  ["task/guarantees-long", PHONE, /1,234,567\.25/],
  ["tasks/guarantees", WIDE, /2 guarantees broke[\s\S]*6 kept/],
  ["tasks/guarantees", PHONE, /2 guarantees broke[\s\S]*6 kept/],
];

describe("each place it is said in", () => {
  it.each(PAGES)(
    "%s at %o, in light and in dark: it says so, nothing is cut off, and axe finds nothing",
    async (state, size, words) => {
      await at(state, size, async (page) => {
        // What was not kept is read in the opened row; that all were kept is on the closed one.
        const row = page.locator(".ofs-guarantees-opens[aria-expanded=false]");
        if (!state.endsWith("-kept") && (await row.count()) > 0) {
          await row.click();
          await settled(page);
        }
        await inEachScheme(page, async (colorScheme) => {
          expect(await page.locator("main").innerText()).toMatch(words);
          await settled(page);
          expect(await page.evaluate<string[]>(CUT)).toEqual([]);
          expect(await page.evaluate<string[]>(OVER)).toEqual([]);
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

/** The left edge of each column's words, from the edge of the card. */
const columnsOf = (page: Page) =>
  page.evaluate<number[]>(`(() => {
    const card = document.querySelector(".ofs-guarantees").getBoundingClientRect().x;
    return [...document.querySelectorAll(".ofs-guarantees-table thead th")].map((th) => {
      const range = document.createRange();
      range.selectNodeContents(th);
      return Math.round(range.getBoundingClientRect().x - card);
    });
  })()`);

describe("the card of the guarantees, 1440 wide, at the design's sizes", () => {
  it("has its tile, its pills and its columns where the design has them", async () => {
    await at("task/guarantees-broken", WIDE, async (page) => {
      const card = await boxOf(page, ".ofs-guarantees");
      expect([round(card.x), round(card.width)]).toEqual([306, 775]);
      const tile = await boxOf(page, ".ofs-guarantees-tile");
      expect([tile.width, tile.height]).toEqual([24, 24]);
      expect(round(tile.x - card.x)).toBe(17);
      const columns = await columnsOf(page);
      for (const [n, x] of [26, 241, 323, 445, 526, 607].entries())
        expect(Math.abs((columns[n] ?? 0) - x), `column ${n}`).toBeLessThan(3);
      const pill = page.locator(".ofs-guarantees-table .kit-pill").first();
      expect(await style(pill, "font-size")).toBe("11.5px");
    });
  });

  it("has what was found beside what comes of it, under its own row", async () => {
    await at("task/guarantees-broken", WIDE, async (page) => {
      const row = await boxOf(
        page,
        ".ofs-guarantees-table tr[data-end=broken]",
      );
      const what = await boxOf(page, ".ofs-guarantees-found-what");
      const next = await boxOf(page, ".ofs-guarantees-found-next");
      expect(what.y).toBeGreaterThanOrEqual(row.y + row.height);
      expect(round(next.y)).toBe(round(what.y));
      expect(round(next.x - what.x - what.width)).toBe(28);
    });
  });

  it("the kept ones are a line that opens in place, and the focus stays on it", async () => {
    await at("task/guarantees-kept", WIDE, async (page) => {
      // The stages that were opened are longer than the window.
      await page.locator(".ofs-guarantees").scrollIntoViewIfNeeded();
      await settled(page);
      const closed = await boxOf(page, ".ofs-guarantees");
      expect(closed.height).toBeLessThanOrEqual(40);
      // Pointing at the words shows the rest of what is known.
      const card = page.getByRole("tooltip");
      await page.mouse.move(closed.x + 60, closed.y + closed.height / 2);
      await card.waitFor();
      expect(await card.locator("dt").allTextContents()).toEqual([
        "Kept",
        "Checked after",
        "When",
      ]);
      await page.screenshot({
        path: join(SHOTS, "next-guarantees-line-card.png"),
      });
      // The whole line is the button's.
      await page.mouse.click(closed.x + 60, closed.y + closed.height / 2);
      await page.locator(".ofs-guarantees-table").waitFor();
      // A card has a little more room over it than a line.
      const opened = await boxOf(page, ".ofs-guarantees");
      expect(opened.y - closed.y).toBeLessThanOrEqual(6);
      const button = page.getByRole("button", { name: "Each guarantee" });
      expect(await button.getAttribute("aria-expanded")).toBe("true");
      await button.focus();
      await page.keyboard.press("Enter");
      await page
        .locator(".ofs-guarantees-table")
        .waitFor({ state: "detached" });
      expect(
        await page.evaluate<string | null>(
          "document.activeElement.textContent",
        ),
      ).toBe("Each guarantee");
    });
  });
});

describe("the rows of the list", () => {
  it("say it in a pill between how often it went back and its state", async () => {
    await at("tasks/guarantees", WIDE, async (page) => {
      const row = page.locator("li", { hasText: "order-export" }).last();
      const parts = await row.innerText();
      expect(parts.replaceAll(/\s+/g, " ")).toMatch(
        /sent back 1× Guarantee broke Implement/,
      );
      // At work and all kept, or without an answer: nothing is said.
      for (const quiet of ["search-index", "address-book"])
        expect(
          await page.locator("li", { hasText: quiet }).last().innerText(),
        ).not.toMatch(/kept|broke/);
    });
  });
});
