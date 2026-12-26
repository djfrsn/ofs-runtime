/**
 * The layout and data components of the new control room (`app/src/kit/`), each in its section of
 * the workbench in a real browser: the sizes and the keyboard. That every state is there, in
 * light and in dark, is in `every-state.ts`; what moves is in `data-parts-motion.test.ts`.
 */
import type { Locator } from "playwright";
import { describe, expect, it } from "vitest";
import {
  computed,
  expectRing,
  servedSections,
  state,
  style,
} from "./support.js";

const onSection = servedSections();

/** The keyboard is on this element. */
const isFocused = (at: Locator) =>
  at.evaluate((e): boolean => e === e.ownerDocument.activeElement);

describe("every section", () => {
  it.each(["link", "stat", "table", "timeline", "chart"])(
    "%s: everything that can be pressed is at least 28 by 28",
    async (part) => {
      await onSection(part, async (page) => {
        const small = await page.evaluate<string[]>(`(() => {
          const parts = [...document.querySelectorAll('.bench-state :is(a, button, summary, input:not([type=radio]))')]
            .filter((e) => e.checkVisibility());
          if (parts.length === 0 && ${JSON.stringify(part)} !== 'timeline') return ['nothing found'];
          return parts.filter((e) => {
            const row = e.matches('.ofs-table-link') ? e.closest('tr') : e;
            const { width, height } = row.getBoundingClientRect();
            return width < 28 || height < 28;
          }).map((e) => e.outerHTML.slice(0, 120));
        })()`);
        expect(small).toEqual([]);
      });
    },
  );
});

describe("the layout", () => {
  it("each step of gap and of size is larger than the one before", async () => {
    await onSection("row", async (page) => {
      const gaps = [];
      for (const gap of ["none", "small", "snug", "medium", "large"])
        gaps.push(
          Number.parseFloat(
            await style(
              state(page, `Gap ${gap}`).locator(".ofs-row"),
              "column-gap",
            ),
          ) || 0,
        );
      expect(gaps).toEqual([...new Set(gaps)].toSorted((a, b) => a - b));
      const widths = await state(page, "Sizes")
        .locator(".ofs-item")
        .evaluateAll((items) =>
          items.map((item) => item.getBoundingClientRect().width),
        );
      expect(widths[0]).toBeGreaterThan(0);
      expect(widths).toEqual([...new Set(widths)].toSorted((a, b) => a - b));
    });
  });

  it("an item takes the columns it spans, and never more than there are", async () => {
    await onSection("grid", async (page) => {
      const grid = state(page, "Column spans").locator(".ofs-grid");
      const [one, two, , three, , all] = await grid
        .locator(".ofs-item")
        .evaluateAll((items) =>
          items.map((item) => item.getBoundingClientRect().width),
        );
      const gap = Number.parseFloat(await style(grid, "column-gap"));
      expect(two).toBeCloseTo((one ?? 0) * 2 + gap, 1);
      expect(three).toBeCloseTo((one ?? 0) * 3 + gap * 2, 1);
      expect(all).toBeCloseTo((await grid.boundingBox())?.width ?? 0, 1);
    });
  });

  it("a split gives its first pane the step and the second the rest", async () => {
    await onSection("split", async (page) => {
      for (const first of ["small", "medium", "large"]) {
        const [one, other] = await state(page, `First ${first}`)
          .locator(".ofs-pane")
          .evaluateAll((panes) =>
            panes.map((pane) => pane.getBoundingClientRect().width),
          );
        expect(`${one}px`, first).toBe(
          await computed(page, "width", `size-pane-${first}`),
        );
        expect(other, first).toBeGreaterThan(0);
      }
    });
  });
});

describe("by keyboard alone", () => {
  it("a link and a statistic's tasks: Tab shows the ring, Enter follows", async () => {
    await onSection("stat", async (page) => {
      const link = state(page, "Up", "window").getByRole("link");
      // The last link before the section.
      await page.locator(".bench-nav a").last().focus();
      await page.keyboard.press("Tab");
      expect(await isFocused(link)).toBe(true);
      await expectRing(link, page);
      await page.keyboard.press("Enter");
      await page.waitForURL("**/tasks?state=failed");
    });
  });

  it("a table: a header sorts, the pages turn, long text opens, a row is followed", async () => {
    await onSection("table", async (page) => {
      const table = state(page, "Rest");
      const said = table.getByRole("status");
      const cost = table.getByRole("button", { name: "Cost" });
      await table.getByRole("button", { name: "State" }).focus();
      await page.keyboard.press("Tab");
      expect(await isFocused(cost)).toBe(true);
      await expectRing(cost, page);
      await page.keyboard.press("Enter");
      const header = table.getByRole("columnheader", { name: "Cost" });
      expect(await header.getAttribute("aria-sort")).toBe("ascending");
      await page.keyboard.press("Space");
      expect(await header.getAttribute("aria-sort")).toBe("descending");

      const next = table.getByRole("button", { name: "Next page" });
      await next.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expectRing(next, page);
      const pages = [await said.textContent()];
      for (const _ of [2, 3]) {
        await page.keyboard.press("Enter");
        pages.push(await said.textContent());
      }
      expect(new Set(pages).size).toBe(3);
      expect(await isFocused(next)).toBe(true);

      const whole = table.getByRole("button", { name: "Show long text" });
      await whole.focus();
      await page.keyboard.press("Space");
      expect(await whole.getAttribute("aria-pressed")).toBe("true");

      await table.getByRole("button", { name: "Pull request" }).focus();
      await page.keyboard.press("Tab");
      const row = table.locator(".ofs-table-link").first();
      expect(await isFocused(row)).toBe(true);
      // The ring is around the whole row, which the link covers.
      await expectRing(row, page, "::after");
      await page.keyboard.press("Enter");
      await page.waitForURL("**/tasks/t-*");
    });
  });

  it("a timeline: the arrow keys and End scroll it", async () => {
    await onSection("timeline", async (page) => {
      const list = page.getByRole("region", { name: "5,000 rows, window" });
      const top = () => list.evaluate((e) => e.scrollTop);
      await list.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expectRing(list, page);
      await page.keyboard.press("ArrowDown");
      await expect.poll(top).toBeGreaterThan(0);
      await page.keyboard.press("End");
      // The last of the whole list is drawn: its place is the list's size.
      await expect
        .poll(() =>
          list
            .getByRole("listitem")
            .last()
            .evaluate(
              (row) =>
                row.getAttribute("aria-posinset") ===
                row.getAttribute("aria-setsize"),
            ),
        )
        .toBe(true);
    });
  });

  it("a chart: the arrow keys go through the values, and its table opens", async () => {
    await onSection("chart", async (page) => {
      const chart = state(page, "Line");
      const drawing = chart.getByRole("img", { name: /^Tasks a day/ });
      const values = chart.locator(".ofs-chart-values");
      await drawing.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expectRing(drawing, page);
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      await values.getByText("Wed").waitFor();
      expect(await values.textContent()).toContain("Sent back: not recorded");
      await page.keyboard.press("ArrowLeft");
      await values.getByText("Tue").waitFor();
      await page.keyboard.press("Tab");
      const summary = chart.locator("summary");
      await expectRing(summary, page);
      await page.keyboard.press("Enter");
      await chart
        .getByRole("table", { name: "Tasks a day by outcome: the numbers" })
        .waitFor();
    });
  });

  it("the filters: an arrow key chooses, and Tab goes on to the range", async () => {
    await onSection("filter", async (page) => {
      const view = state(page, "In a view");
      await view.getByRole("radio", { name: "All" }).focus();
      await page.keyboard.press("ArrowRight");
      const chosen = view.locator('.ofs-filter-choice[data-chosen="true"]');
      expect(await chosen.getByRole("radio").isChecked()).toBe(true);
      await expectRing(chosen, page);
      await page.keyboard.press("Tab");
      await expectRing(view.getByRole("textbox", { name: "from" }), page);
    });
  });
});

describe("a table and a statistic", () => {
  it("a table's long text in full, with its button selected", async () => {
    await onSection("table", async (page) => {
      for (const surface of ["window", "card"]) {
        const heights = [];
        for (const name of ["Long text", "Long text in full"])
          heights.push(
            (
              await state(page, name, surface)
                .locator("tbody tr")
                .first()
                .boundingBox()
            )?.height ?? 0,
          );
        const [cut = 0, whole = 0] = heights;
        expect(cut).toBeGreaterThan(0);
        expect(whole).toBeGreaterThan(cut);
        const button = state(page, "Long text in full", surface).getByRole(
          "button",
          { name: "Show long text in full" },
        );
        expect(await button.getAttribute("aria-pressed")).toBe("true");
      }
    });
  });

  it("a table's columns are as wide whatever its rows hold, and a narrow window keeps their size", async () => {
    await onSection("table", async (page) => {
      const widthsOf = (name: string) =>
        state(page, name)
          .locator("th")
          .evaluateAll((cells) =>
            cells.map((cell) => cell.getBoundingClientRect().width),
          );
      let sizes: number[] | undefined;
      for (const width of [1360, 700]) {
        await page.setViewportSize({ width, height: 900 });
        const rest = await widthsOf("Rest");
        // The first fills; the others have their size, also in the narrow window.
        sizes ??= rest.slice(1);
        expect(rest.slice(1)).toEqual(sizes);
        expect(Math.min(...rest)).toBeGreaterThan(0);
        for (const name of [
          "Loading",
          "Empty",
          "Error",
          "Long text",
          "No text",
        ])
          expect(await widthsOf(name), `${name}, ${width}`).toEqual(rest);
      }
    });
  });

  it("a long link in full wraps in its cell, and nothing is past the table's edge", async () => {
    await onSection("table", async (page) => {
      const table = state(page, "Long text in full");
      for (const width of [1360, 1100, 900]) {
        await page.setViewportSize({ width, height: 900 });
        const cut = await table.locator(".ofs-table-scroller").evaluate((e) => {
          const parts = [...e.querySelectorAll("td, td *:not(.kit-spoken)")];
          const { right } = e.getBoundingClientRect();
          return [e, ...parts]
            .filter(
              (one) =>
                one.scrollWidth > one.clientWidth + 1 &&
                e.ownerDocument.defaultView.getComputedStyle(one).display !==
                  "inline",
            )
            .concat(
              parts.filter((one) => one.getBoundingClientRect().right > right),
            )
            .map((one) => one.outerHTML.slice(0, 100));
        });
        expect(cut, `${width}`).toEqual([]);
        // It is on several lines.
        const link = table.locator("td .ofs-link-text");
        expect((await link.boundingBox())?.height).toBeGreaterThan(
          Number.parseFloat(await style(link, "line-height")) * 2,
        );
      }
    });
  });

  it("the ring of a statistic's link clears the line above it", async () => {
    await onSection("stat", async (page) => {
      for (const surface of ["window", "card"]) {
        const stat = state(page, "Focus", surface);
        const link = stat.getByRole("link");
        await expectRing(link, page);
        const reach =
          Number.parseFloat(await style(link, "outline-width")) +
          Number.parseFloat(await style(link, "outline-offset"));
        const above = await stat.locator(".ofs-stat-change").boundingBox();
        const box = await link.boundingBox();
        if (above === null || box === null) throw new Error("not drawn");
        expect(box.y - reach).toBeGreaterThan(above.y + above.height);
      }
    });
  });
});

describe("a chart's series", () => {
  it("differ by shape as well as by colour, and a missing value is a gap", async () => {
    await onSection("chart", async (page) => {
      const bars = state(page, "All series").locator(".recharts-bar");
      const series = await bars.count();
      expect(series).toBeGreaterThan(1);
      const fills = await bars.evaluateAll((all) =>
        all.map((bar) => bar.querySelector("path")?.getAttribute("fill")),
      );
      expect(new Set(fills).size).toBe(series);
      const line = state(page, "Line").locator(".recharts-line-curve");
      const dashes = [];
      for (const path of await line.all())
        dashes.push(await style(path, "stroke-dasharray"));
      expect(dashes.length).toBeGreaterThan(1);
      expect(new Set(dashes).size).toBe(dashes.length);
      // Two pieces: it starts again after the day with nothing recorded.
      expect((await line.nth(1).getAttribute("d"))?.match(/M/g)).toHaveLength(
        2,
      );
    });
  });
});
