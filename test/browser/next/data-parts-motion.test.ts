/**
 * What moves in the layout and data components of the new control room, as the browser runs it,
 * and what must not move: a number that changes, a part that loads, a row that arrives.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import {
  cssOf,
  moved,
  type Moved,
  SECTIONS,
  serveParts,
  state,
  token,
} from "./parts.js";

const onPart = serveParts();

const EASE = "cubic-bezier(0.2, 0.7, 0.2, 1)";

interface Animated {
  what: string;
  part: string;
  /** Makes it move; without it, it moves when the page is opened. */
  act?: (page: Page) => Promise<void>;
  /** The class of the element that moves, and what of it. */
  on: string;
  name: string;
  duration: number;
}

/** Everything that moves in these components, other than the pulse. */
const ANIMATED: Animated[] = [
  {
    what: "a link under the pointer",
    part: "link",
    act: (page) => state(page, "Rest").getByRole("link").first().hover(),
    on: "ofs-link-text",
    name: "text-decoration-color",
    duration: 120,
  },
  {
    what: "a header under the pointer",
    part: "table",
    act: (page) =>
      state(page, "Rest").getByRole("button", { name: "Cost" }).hover(),
    on: "ofs-table-sort",
    name: "background-color",
    duration: 120,
  },
  {
    what: "a button of the table that is selected",
    part: "table",
    act: async (page) => {
      const button = state(page, "Rest").getByRole("button", {
        name: "Show long text",
      });
      await button.focus();
      await page.keyboard.press("Enter");
    },
    on: "ofs-table-button",
    name: "background-color",
    duration: 120,
  },
  {
    what: "a row under the pointer",
    part: "table",
    act: (page) => state(page, "Rest").locator("tbody tr").first().hover(),
    on: "TR",
    name: "background-color",
    duration: 120,
  },
  {
    what: "a choice that is selected",
    part: "filter",
    act: async (page) => {
      const view = state(page, "In a view");
      await view.getByRole("radio", { name: "All" }).focus();
      await page.keyboard.press("ArrowRight");
    },
    on: "ofs-filter-choice",
    name: "background-color",
    duration: 120,
  },
  {
    what: "a bar of progress",
    part: "progress",
    act: (page) =>
      state(page, "Bar").getByRole("button", { name: "Next step" }).click(),
    on: "ofs-progress-fill",
    name: "transform",
    duration: 120,
  },
  {
    what: "a segment of progress",
    part: "progress",
    act: (page) =>
      state(page, "Segments")
        .getByRole("button", { name: "Next step" })
        .click(),
    on: "ofs-progress-segment",
    name: "background-color",
    duration: 120,
  },
  {
    what: "the values of a chart, a popup",
    part: "chart",
    act: async (page) => {
      await state(page, "Line").locator("svg[role=img]").focus();
      await page.keyboard.press("ArrowRight");
    },
    on: "ofs-chart-values",
    name: "ofs-chart-values",
    duration: 160,
  },
  {
    what: "the bars of a chart, first drawn",
    part: "chart",
    on: "recharts-bar",
    name: "ofs-chart-draw",
    duration: 240,
  },
  {
    what: "the line of a chart, first drawn",
    part: "chart",
    on: "recharts-line",
    name: "ofs-chart-draw",
    duration: 240,
  },
];

const isOf = ({ on, name }: Animated) =>
  function (move: Moved): boolean {
    return move.name === name && move.on.split(" ").includes(on);
  };

describe("motion", () => {
  it.each(ANIMATED)("$what takes its token and ends in time", async (one) => {
    await onPart(one.part, async (page) => {
      await one.act?.(page);
      const mine = async () => (await moved(page)).filter(isOf(one));
      await expect.poll(async () => (await mine()).length).toBeGreaterThan(0);
      await expect
        .poll(async () => (await mine()).every(({ ended }) => ended))
        .toBe(true);
      for (const move of await mine())
        expect(move).toMatchObject({
          duration: one.duration,
          easing: EASE,
          endless: false,
        });
    });
  });

  it.each(ANIMATED)("$what does not move under reduced motion", async (one) => {
    await onPart(
      one.part,
      async (page) => {
        await one.act?.(page);
        await page.evaluate(
          "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(0))))",
        );
        expect(await moved(page)).toEqual([]);
        expect(
          await page.evaluate<number>("document.getAnimations().length"),
        ).toBe(0);
      },
      { still: true },
    );
  });

  it("only what is live moves by itself: a steady pulse, and none under reduced motion", async () => {
    for (const still of [false, true])
      for (const part of Object.keys(SECTIONS))
        await onPart(
          part,
          async (page) => {
            const running = () =>
              page.evaluate<unknown[]>(`document
                .getAnimations()
                .map((a) => [
                  a.animationName,
                  a.effect.getComputedTiming().duration,
                  a.effect.getKeyframes()[0].easing,
                  a.effect.target.closest('.ofs-state')?.dataset.live,
                ])`);
            const live = await page.locator('[data-live="true"]').count();
            // A chart is drawn first; once that is over only the pulses are left.
            await expect
              .poll(running, { message: part })
              .toEqual(
                Array.from({ length: still ? 0 : live }, () => [
                  "ofs-pulse",
                  1200,
                  "cubic-bezier(0.45, 0, 0.55, 1)",
                  "true",
                ]),
              );
            if (["key-value", "table", "timeline"].includes(part))
              expect(live).toBeGreaterThan(0);
          },
          { still },
        );
  });

  it("a press shows in its frame, also while the fill of the hover runs", async () => {
    await onPart("table", async (page) => {
      const header = state(page, "Rest").getByRole("button", { name: "Cost" });
      await header.hover();
      await page.mouse.down();
      expect(await cssOf(header, "background-color")).toBe(
        await token(page, "background-color", "surface-active"),
      );
      expect(await cssOf(header, "transition-duration")).toBe("0s");
      await page.mouse.up();
      expect(
        await state(page, "Rest").getByRole("status").textContent(),
      ).toContain("sorted by Cost");
    });
  });

  it("the numbers of a chart change in place, without being drawn from nothing again", async () => {
    await onPart("chart", async (page) => {
      const draws = async () =>
        (await moved(page)).filter(({ name }) => name === "ofs-chart-draw");
      await expect
        .poll(async () => (await draws()).length)
        .toBe(await page.locator(".recharts-bar, .recharts-line").count());
      await expect
        .poll(async () => (await draws()).every(({ ended }) => ended))
        .toBe(true);
      const before = (await draws()).length;
      await page
        .getByRole("button", { name: "Other numbers on the card" })
        .click();
      await state(page, "Bars").getByText("Succeeded: 4 to 8").waitFor();
      expect(await draws()).toHaveLength(before);
    });
  });
});

/** The height of the component itself in a state. */
const heightOf = async (page: Page, name: string, at: string) =>
  (await state(page, name).locator(at).boundingBox())?.height;

describe("nothing shifts", () => {
  /** Where a number that changes in place is: a section, a state, the element. */
  const NUMBERS = [
    ["stat", "Up", ".ofs-stat-value"],
    ["stat", "Up", ".ofs-stat-change"],
    ["stat", "Up", ".ofs-stat-tasks .ofs-link"],
    ["progress", "Bar", ".ofs-progress-said"],
    ["key-value", "Every type", ".ofs-figures"],
    ["table", "Rest", "td[data-type=number]"],
    ["table", "Rest", "td[data-type=time] time"],
    ["table", "Rest", ".ofs-table-said"],
    ["table", "Rest", ".ofs-table-page"],
    ["timeline", "Rest", ".ofs-timeline-time"],
    ["chart", "Bars", ".ofs-chart-summary"],
  ] as const;

  it.each(NUMBERS)(
    "%s, %s: the figures of %s are of one width",
    async (part, name, at) => {
      await onPart(part, async (page) => {
        const element = state(page, name).locator(at).first();
        expect(await cssOf(element, "font-variant-numeric")).toContain(
          "tabular-nums",
        );
        const widths = await element.evaluate((e): number[] => {
          const root = e.ownerDocument;
          // 4 is NodeFilter.SHOW_TEXT.
          const walk = root.createTreeWalker(e, 4);
          const texts: { nodeValue: string }[] = [];
          while (walk.nextNode()) texts.push(walk.currentNode);
          const range = root.createRange();
          range.selectNodeContents(e);
          return ["1", "8", "0", "4"].map((digit) => {
            for (const text of texts)
              text.nodeValue = text.nodeValue.replace(/\d/g, digit);
            return range.getBoundingClientRect().width;
          });
        });
        expect(widths[0]).toBeGreaterThan(0);
        expect(new Set(widths).size).toBe(1);
      });
    },
  );

  it.each([
    ["stat", "Up", ".ofs-stat"],
    ["table", "Rest", ".ofs-table"],
    ["timeline", "Focus", ".ofs-timeline"],
    ["chart", "Bars", ".ofs-chart"],
  ])(
    "%s holds the size it will have while it loads",
    async (part, full, at) => {
      await onPart(part, async (page) => {
        const height = await heightOf(page, full, at);
        expect(height).toBeGreaterThan(0);
        expect(await heightOf(page, "Loading", at)).toBe(height);
      });
    },
  );

  it("a chart has one height, with a summary that wraps and with no legend", async () => {
    await onPart("chart", async (page) => {
      for (const width of [1360, 640]) {
        await page.setViewportSize({ width, height: 800 });
        const loading = await heightOf(page, "Loading", ".ofs-chart");
        expect(loading).toBeGreaterThan(0);
        for (const name of [
          "Bars",
          "All series",
          "Line",
          "Distribution",
          "More than five series",
          "Empty",
          "Error",
        ])
          expect(
            await heightOf(page, name, ".ofs-chart"),
            `${name}, ${width}`,
          ).toBe(loading);
      }
      // In the narrow page the summary has both its lines, and there is still room to draw.
      const wrapped = state(page, "More than five series");
      const line = await wrapped
        .locator(".ofs-chart-summary")
        .evaluate((e): number =>
          Number.parseFloat(
            e.ownerDocument.defaultView.getComputedStyle(e).lineHeight,
          ),
        );
      expect(
        (await wrapped.locator(".ofs-chart-summary").boundingBox())?.height,
      ).toBeGreaterThan(line * 1.5);
      expect(
        (await wrapped.locator(".ofs-chart-plot").boundingBox())?.height,
      ).toBeGreaterThan(120);
    });
  });

  it("a last page that is not full keeps the pager in its place", async () => {
    await onPart("table", async (page) => {
      const table = state(page, "Rest");
      const next = table.getByRole("button", { name: "Next page" });
      // Under the top of the table: a click may scroll the page.
      const place = async () =>
        ((await next.boundingBox())?.y ?? 0) -
        ((await table.locator("table").boundingBox())?.y ?? 0);
      const before = await place();
      expect(before).toBeGreaterThan(5 * 36);
      await next.click();
      await next.click();
      expect(await table.locator("tbody tr[data-link]").count()).toBe(2);
      expect(await place()).toBe(before);
    });
  });

  it("a row that arrives moves no other", async () => {
    await onPart("timeline", async (page) => {
      const rows = state(page, "Rest").locator("li");
      const places = () =>
        rows.evaluateAll((items) =>
          items.slice(0, 4).map((item): number => {
            const list = item.parentElement.getBoundingClientRect();
            return item.getBoundingClientRect().top - list.top;
          }),
        );
      const before = await places();
      expect(before).toEqual([0, 36, 72, 108]);
      await state(page, "Rest").getByRole("button").click();
      await expect.poll(() => rows.count()).toBe(5);
      expect(await places()).toEqual(before);
    });
  });
});
