/**
 * The layout and data components of the new control room (`app/src/kit/`), each in its section of
 * the workbench in a real browser: the sizes, the keyboard, and what a pointer makes. That every
 * state is there, in light and in dark, is in `sections.test.ts`; what moves is in
 * `data-parts-motion.test.ts`.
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
  it.each(["link", "stat", "table", "timeline", "chart", "filter"])(
    "%s: everything that can be pressed is at least 28 by 28, and has a name",
    async (part) => {
      await onSection(part, async (page) => {
        const small = await page.evaluate<string[]>(`(() => {
          const parts = [...document.querySelectorAll('.bench-state :is(a, button, summary, input:not([type=radio]), .ofs-filter-choice)')]
            .filter((e) => e.checkVisibility());
          if (parts.length === 0 && ${JSON.stringify(part)} !== 'timeline') return ['nothing found'];
          return parts.filter((e) => {
            const row = e.matches('.ofs-table-link') ? e.closest('tr') : e;
            const { width, height } = row.getBoundingClientRect();
            return width < 28 || height < 28 || (e.textContent + (e.ariaLabel ?? '') + (e.labels?.[0]?.textContent ?? '')).trim() === '';
          }).map((e) => e.outerHTML.slice(0, 120));
        })()`);
        expect(small).toEqual([]);
      });
    },
  );
});

describe("the layout", () => {
  it("the gaps and the sizes are the tokens'", async () => {
    await onSection("row", async (page) => {
      for (const [gap, px] of [
        ["none", "normal"],
        ["small", "8px"],
        ["medium", "16px"],
        ["large", "24px"],
      ])
        expect(
          await style(
            state(page, `Gap ${gap}`).locator(".ofs-row"),
            "column-gap",
          ),
        ).toBe(px);
      const widths = await state(page, "Sizes")
        .locator(".ofs-item")
        .evaluateAll((items) =>
          items.map((item) => item.getBoundingClientRect().width),
        );
      expect(widths.slice(0, 3)).toEqual([96, 192, 288]);
      expect(widths[3]).toBeGreaterThan(288);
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
      expect(two).toBeCloseTo((one ?? 0) * 2 + 16, 1);
      expect(three).toBeCloseTo((one ?? 0) * 3 + 32, 1);
      expect(all).toBeCloseTo((await grid.boundingBox())?.width ?? 0, 1);
    });
  });

  it("a split gives its first pane the step and the second the rest", async () => {
    await onSection("split", async (page) => {
      for (const [first, px] of [
        ["small", 240],
        ["medium", 360],
        ["large", 480],
      ] as const) {
        const box = await state(page, `First ${first}`)
          .locator(".ofs-pane")
          .first()
          .boundingBox();
        expect(box?.width).toBe(px);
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
      expect(await said.textContent()).toBe(
        "1 to 5 of 12 rows, sorted by Cost, ascending",
      );
      await page.keyboard.press("Space");
      expect(await said.textContent()).toContain("descending");

      const next = table.getByRole("button", { name: "Next page" });
      await next.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expectRing(next, page);
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      expect(await said.textContent()).toContain("11 to 12 of 12 rows");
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
      await list.getByText("Turn 5000", { exact: true }).waitFor();
      expect(await list.getByRole("listitem").count()).toBeLessThan(40);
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

  it("the filters narrow the table and the chart of their view", async () => {
    await onSection("filter", async (page) => {
      const view = state(page, "In a view");
      const names = () =>
        view
          .locator(".ofs-stack > .ofs-table tbody .ofs-table-words")
          .allTextContents();
      const all = view.getByRole("radio", { name: "All" });
      await all.focus();
      await page.keyboard.press("ArrowRight");
      expect(await names()).toEqual(["X-login", "12", "X-search", "48"]);
      expect(await view.locator(".ofs-chart-summary").textContent()).toContain(
        "Minutes: 12 to 48, last 48.",
      );
      await expectRing(
        view.locator('.ofs-filter-choice[data-chosen="true"]'),
        page,
      );
      await page.keyboard.press("Tab");
      await page.keyboard.type("20");
      await expectRing(view.getByRole("textbox", { name: "from" }), page);
      expect(await names()).toEqual(["X-search", "48"]);
      await page.keyboard.press("Tab");
      await page.keyboard.type("9");
      expect(await view.locator(".ofs-filter-problem").textContent()).toBe(
        "Not used: 20 is more than 9. Still used: from 20",
      );
      expect(await names()).toEqual(["X-search", "48"]);
      await page.keyboard.press("Escape");
      expect(await view.locator(".ofs-filter-problem").textContent()).toBe("");
    });
  });
});

describe("a state that a pointer or a press makes is drawn without one", () => {
  it("a chart's values under the pointer, its pressed control and its open table", async () => {
    await onSection("chart", async (page) => {
      for (const surface of ["window", "card"]) {
        for (const name of ["Hover", "Hover on bars"]) {
          const values = state(page, name, surface).locator(
            ".ofs-chart-values",
          );
          await values.waitFor();
          expect(await values.textContent()).toContain("TueSucceeded: 6");
          expect(
            await state(page, name, surface)
              .locator(".recharts-tooltip-cursor")
              .count(),
          ).toBe(1);
        }
        expect(
          await style(
            state(page, "Pressed", surface).locator("summary"),
            "background-color",
          ),
        ).toBe(await computed(page, "background-color", "surface-active"));
        await state(page, "Table open", surface).getByRole("table").waitFor();
      }
      // At rest neither is there.
      const rest = state(page, "Line");
      expect(await rest.locator(".ofs-chart-values").count()).toBe(0);
      expect(await rest.getByRole("table").count()).toBe(0);
    });
  });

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
        expect(cut).toBe(36);
        expect(whole).toBeGreaterThan(cut);
        const button = state(page, "Long text in full", surface).getByRole(
          "button",
          { name: "Show long text in full" },
        );
        expect(await button.getAttribute("aria-pressed")).toBe("true");
      }
    });
  });

  it("a table's columns are as wide whatever its rows hold, and never less than their size", async () => {
    await onSection("table", async (page) => {
      const widthsOf = (name: string) =>
        state(page, name)
          .locator("th")
          .evaluateAll((cells) =>
            cells.map((cell) => cell.getBoundingClientRect().width),
          );
      for (const width of [1360, 700]) {
        await page.setViewportSize({ width, height: 900 });
        const rest = await widthsOf("Rest");
        // The first fills; the others have their size.
        expect(rest[0]).toBeGreaterThanOrEqual(192);
        expect(rest.slice(1)).toEqual([192, 192, 192, 192, 96]);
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
        const link = await table.locator("td .ofs-link-text").boundingBox();
        expect(link?.height).toBeGreaterThan(100);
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
      expect(await bars.count()).toBe(5);
      const fills = await bars.evaluateAll((all) =>
        all.map((bar) => bar.querySelector("path")?.getAttribute("fill")),
      );
      expect(new Set(fills).size).toBe(5);
      const line = state(page, "Line").locator(".recharts-line-curve");
      const dashes = [];
      for (const path of await line.all())
        dashes.push(await style(path, "stroke-dasharray"));
      expect(new Set(dashes).size).toBe(5);
      // Two pieces: it starts again after the day with nothing recorded.
      expect((await line.nth(1).getAttribute("d"))?.match(/M/g)).toHaveLength(
        2,
      );
    });
  });
});

describe("a state", () => {
  it.each([
    "key-value",
    "stat",
    "table",
    "timeline",
    "chart",
    "filter",
    "pill",
    "toast",
    "data-state",
    "button",
  ])("%s: every mark of a state stands beside its word", async (part) => {
    await onSection(part, async (page) => {
      const marks = page.locator(".bench-component .kit-mark");
      const words = await marks.evaluateAll((all) =>
        all.map((one) => one.parentElement?.textContent?.trim()),
      );
      expect(words.length).toBeGreaterThan(0);
      expect(words.filter((word) => !word)).toEqual([]);
      // Bad without a word given still says it is bad.
      if (part === "table") expect(words).toContain("bad");
      // The word and the colour change in one frame.
      expect(await style(marks.first(), "transition-duration")).toBe("0s");
    });
  });
});
