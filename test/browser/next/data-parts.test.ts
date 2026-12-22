/**
 * The layout and data components of the new control room (`app/src/kit/`), each in its section of
 * the workbench (`/workbench?part=<id>`) in a real browser: every state in light and in dark with
 * axe and the server's policy, the sizes, and the keyboard. What moves is in
 * `data-parts-motion.test.ts`. With OFS_UI_PART_SHOTS=1 each section is also written to
 * `test-output/`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Locator } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import {
  cssOf,
  expectRing,
  SECTIONS,
  serveParts,
  state,
  token,
} from "./parts.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const onPart = serveParts();

/** The keyboard is on this element. */
const isFocused = (at: Locator) =>
  at.evaluate((e): boolean => e === e.ownerDocument.activeElement);

describe("every section", () => {
  for (const scheme of ["light", "dark"] as const)
    it.each(Object.entries(SECTIONS))(
      `%s draws its states, and axe finds nothing (${scheme})`,
      async (part, states) => {
        await onPart(
          part,
          async (page) => {
            for (const surface of ["window", "card"]) {
              const labels = await page
                .locator(
                  `[data-surface="${surface}"] > [data-state] > .bench-state-name`,
                )
                .allTextContents();
              expect(labels, surface).toEqual(states);
            }
            await page.evaluate(AXE);
            const found = await page.evaluate<string[]>(
              "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
            );
            expect(found).toEqual([]);
            // No part is wider than the page, however long its text.
            expect(
              await page.evaluate<number>(
                "document.documentElement.scrollWidth - document.documentElement.clientWidth",
              ),
            ).toBe(0);
            if (process.env["OFS_UI_PART_SHOTS"] === "1") {
              mkdirSync(SHOTS, { recursive: true });
              await page.screenshot({
                path: join(SHOTS, `part-${part}-${scheme}.png`),
                fullPage: true,
              });
            }
          },
          { scheme },
        );
      },
    );

  it.each(["link", "stat", "table", "timeline", "chart", "filter"])(
    "%s: everything that can be pressed is at least 28 by 28, and has a name",
    async (part) => {
      await onPart(part, async (page) => {
        const small = await page.evaluate<string[]>(`(() => {
          const parts = [...document.querySelectorAll('[data-state] :is(a, button, summary, input:not([type=radio]), .ofs-filter-choice)')]
            .filter((e) => e.checkVisibility() && /ofs-/.test(e.className + (e.closest('.ofs-chart, .ofs-filter') ? 'ofs-' : '')));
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
    await onPart("row", async (page) => {
      for (const [gap, px] of [
        ["none", "normal"],
        ["small", "8px"],
        ["medium", "16px"],
        ["large", "24px"],
      ])
        expect(
          await cssOf(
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
    await onPart("grid", async (page) => {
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
    await onPart("split", async (page) => {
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
    await onPart("stat", async (page) => {
      const link = state(page, "Up", "window").getByRole("link");
      await page.getByRole("link", { name: "Filter" }).focus();
      await page.keyboard.press("Tab");
      expect(await isFocused(link)).toBe(true);
      await expectRing(link, page);
      await page.keyboard.press("Enter");
      await page.waitForURL("**/tasks?state=failed");
    });
  });

  it("a table: a header sorts, the pages turn, long text opens, a row is followed", async () => {
    await onPart("table", async (page) => {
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
      const ring = await row.evaluate((e): string[] => {
        const drawn = e.ownerDocument.defaultView.getComputedStyle(
          e,
          "::after",
        );
        return [drawn.outlineStyle, drawn.outlineWidth, drawn.outlineColor];
      });
      expect(ring).toEqual([
        "solid",
        "2px",
        await token(page, "color", "accent"),
      ]);
      await page.keyboard.press("Enter");
      await page.waitForURL("**/tasks/t-*");
    });
  });

  it("a timeline: the arrow keys and End scroll it", async () => {
    await onPart("timeline", async (page) => {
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
    await onPart("chart", async (page) => {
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
    await onPart("filter", async (page) => {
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
    await onPart("chart", async (page) => {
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
          await cssOf(
            state(page, "Pressed", surface).locator("summary"),
            "background-color",
          ),
        ).toBe(await token(page, "background-color", "surface-active"));
        await state(page, "Table open", surface).getByRole("table").waitFor();
      }
      // At rest neither is there.
      const rest = state(page, "Line");
      expect(await rest.locator(".ofs-chart-values").count()).toBe(0);
      expect(await rest.getByRole("table").count()).toBe(0);
    });
  });

  it("a table's long text in full, with its button selected", async () => {
    await onPart("table", async (page) => {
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
});

describe("a chart's series", () => {
  it("differ by shape as well as by colour, and a missing value is a gap", async () => {
    await onPart("chart", async (page) => {
      const bars = state(page, "All series").locator(".recharts-bar");
      expect(await bars.count()).toBe(5);
      const fills = await bars.evaluateAll((all) =>
        all.map((bar) => bar.querySelector("path")?.getAttribute("fill")),
      );
      expect(new Set(fills).size).toBe(5);
      const line = state(page, "Line").locator(".recharts-line-curve");
      const dashes = [];
      for (const path of await line.all())
        dashes.push(await cssOf(path, "stroke-dasharray"));
      expect(new Set(dashes).size).toBe(5);
      // Two pieces: it starts again after the day with nothing recorded.
      expect((await line.nth(1).getAttribute("d"))?.match(/M/g)).toHaveLength(
        2,
      );
    });
  });
});

describe("a state", () => {
  it.each(["key-value", "stat", "table", "timeline", "filter"])(
    "%s: every mark of a state stands beside its word",
    async (part) => {
      await onPart(part, async (page) => {
        const words = await page
          .locator(".ofs-state")
          .evaluateAll((all) => all.map((one) => one.textContent?.trim()));
        expect(words.length).toBeGreaterThan(0);
        expect(words.filter((word) => !word)).toEqual([]);
        // Bad without a word given still says it is bad.
        if (part === "table") expect(words).toContain("bad");
        // The word and the colour change in one frame.
        const mark = page.locator(".ofs-state-mark").first();
        expect(await cssOf(mark, "transition-duration")).toBe("0s");
      });
    },
  );
});
