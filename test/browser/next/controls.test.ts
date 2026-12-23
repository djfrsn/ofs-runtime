/**
 * The controls of the new control room (`app/src/kit/`), in a real browser, each on its section of
 * the workbench: how each is drawn, and that nothing shifts. That every state is there, in light and
 * in dark, is in `sections.test.ts`; how they move and how the keyboard works them is in
 * `controls-motion.test.ts` and `controls-keyboard.test.ts`. Every test ends by checking that the
 * server's policy was not violated.
 */
import type { Locator } from "playwright";
import { describe, expect, it } from "vitest";
import {
  colour,
  computed,
  inState,
  servedSections,
  settled,
  state,
  style,
} from "./support.js";

const onSection = servedSections();

const width = async (part: Locator) => (await part.boundingBox())?.width;

describe("how it is drawn", () => {
  it.each([
    { section: "field", of: "field", part: "input" },
    { section: "field", of: "textarea", part: "textarea" },
    { section: "select", of: "select", part: ".kit-select" },
  ])(
    "a $of answers the pointer with its edge, and only a disabled one is grey",
    async ({ section, of, part }) => {
      await onSection(section, async (page) => {
        const card = await colour(page, "surface-card");
        const strong = await colour(page, "line-strong");
        for (const how of ["hover", "pressed"]) {
          const control = state(page, `${of}, ${how}`).locator(part);
          expect(await style(control, "background-color"), how).toBe(card);
          expect(await style(control, "border-top-color"), how).toBe(strong);
        }
        const rest = state(page, `${of}, rest`).locator(part);
        expect(await style(rest, "border-top-color")).not.toBe(strong);
        const off = of === "select" ? "disabled" : `${of}, disabled`;
        const disabled = state(page, off).locator(part);
        expect(await style(disabled, "background-color")).toBe(
          await colour(page, "surface-muted"),
        );
      });
    },
  );

  it("another tab's view takes the place of the one before it: nothing under the tabs moves", async () => {
    await onSection("tabs", async (page) => {
      const one = "underline, one selected, rest";
      // Every height the state has, frame by frame, while two more tabs are shown in turn.
      await page.evaluate(`(() => {
        const state = ${inState(one, "")};
        window.heights = new Set();
        const read = () => {
          window.heights.add(state.getBoundingClientRect().height);
          requestAnimationFrame(read);
        };
        read();
      })()`);
      const tabs = state(page, one).getByRole("tab");
      await tabs.first().focus();
      for (const _ of ["Changes", "Checks"]) {
        await page.keyboard.press("ArrowRight");
        await page.evaluate(
          "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))",
        );
      }
      await expect
        .poll(() => tabs.last().getAttribute("aria-selected"))
        .toBe("true");
      await settled(page);
      expect(await page.evaluate("window.heights.size")).toBe(1);
    });
  });

  it("a long tab is one line, cut, with its whole label as title, and the row scrolls", async () => {
    await onSection("tabs", async (page) => {
      const radius = await computed(
        page,
        "border-top-left-radius",
        "radius-sm",
      );
      for (const look of ["underline", "pill"]) {
        const row = state(page, `${look}, long text`).getByRole("tablist");
        const tabs = row.getByRole("tab");
        const long = await tabs.first().boundingBox();
        const next = await tabs.nth(1).boundingBox();
        expect([long?.height, long?.y]).toEqual([next?.height, next?.y]);
        expect(`${long?.width}px`).toBe(
          await computed(page, "width", "size-tab"),
        );
        expect(await tabs.first().getAttribute("title")).toBe(
          await tabs.first().textContent(),
        );
        const text = tabs.first().locator(".kit-tab-text");
        expect(await style(text, "text-overflow")).toBe("ellipsis");
        for (const cut of [text, row])
          expect(await cut.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(
            true,
          );
        // The last one comes into the row when the arrow keys reach it.
        await tabs.first().focus();
        for (const _ of ["Changes", "Checks"])
          await page.keyboard.press("ArrowRight");
        await expect
          .poll(() => tabs.last().getAttribute("aria-selected"))
          .toBe("true");
        const [last, place] = [
          await tabs.last().boundingBox(),
          await row.boundingBox(),
        ];
        if (last === null || place === null) throw new Error("not drawn");
        expect(last.x + last.width).toBeLessThanOrEqual(place.x + place.width);
      }
      const tab = state(page, "underline, one selected, rest").getByRole("tab");
      expect(await style(tab.first(), "border-top-left-radius")).toBe(radius);
    });
  });

  it("five toasts are all in sight, each with the mark of its state, and only the run beats", async () => {
    await onSection("toast", async (page) => {
      await settled(page);
      const five = state(
        page,
        "ok, fail, run, warn, merge (five, the most shown at once)",
      );
      const room = await five.locator(".bench-stage").boundingBox();
      const toasts = five.locator(".kit-toast");
      expect(await toasts.count()).toBe(5);
      for (const toast of await toasts.all()) {
        expect(await toast.isVisible()).toBe(true);
        expect((await toast.boundingBox())?.y).toBeGreaterThan(room?.y ?? 0);
        expect(await width(toast.locator("> .kit-mark"))).toBe(8);
      }
      const marks = await five
        .locator(".kit-mark")
        .evaluateAll((all) =>
          all.map((mark) => mark.getAttribute("data-state")),
        );
      expect(marks.toSorted()).toEqual(["fail", "merge", "ok", "run", "warn"]);
      const beats = five.locator(".kit-live");
      expect(await beats.count()).toBe(1);
      expect(await beats.getAttribute("data-state")).toBe("run");
    });
  });

  it("a short command is one line beside its button, and a long one has the whole width under it", async () => {
    await onSection("command", async (page) => {
      const short = state(page, "command, rest");
      const text = await short.locator("code").boundingBox();
      const copy = await short.getByRole("button").boundingBox();
      if (text === null || copy === null) throw new Error("not drawn");
      expect(text.x + text.width).toBeLessThan(copy.x);
      const [textMiddle, copyMiddle] = [text, copy].map(
        (box) => box.y + box.height / 2,
      );
      expect(Math.abs((textMiddle ?? 0) - (copyMiddle ?? 0))).toBeLessThan(2);
      expect(text.height).toBeLessThan(copy.height);
      const long = state(page, "long text");
      const button = await long.getByRole("button").boundingBox();
      const right = await page.evaluate<number>(`(() => {
        const range = document.createRange();
        range.selectNodeContents(${inState("long text", "code")});
        return Math.max(...[...range.getClientRects()].map((line) => line.right));
      })()`);
      expect(right).toBeGreaterThan((button?.x ?? Infinity) + 20);
    });
  });
});

describe("nothing shifts", () => {
  it("a select that opens moves neither its field nor what is in it", async () => {
    await onSection("select", async (page) => {
      const field = state(page, "select, rest").locator(".kit-field");
      const parts = [
        field,
        field.locator(".kit-field-label"),
        field.getByRole("combobox"),
        field.locator(".kit-field-note"),
      ];
      const boxes = () => Promise.all(parts.map((part) => part.boundingBox()));
      const before = await boxes();
      await field.getByRole("combobox").focus();
      await page.keyboard.press("Enter");
      await field.getByRole("listbox").waitFor();
      expect(await boxes()).toEqual(before);
    });
  });

  it("a tooltip that shows moves nothing beside its control", async () => {
    await onSection("tooltip", async (page) => {
      const place = state(page, "closed");
      // In a grid with a gap, one more item would make it higher.
      await page.evaluate(
        `Object.assign(${inState("closed", "button")}.parentElement.style, { display: 'grid', gap: '20px' })`,
      );
      const before = await place.boundingBox();
      await page.keyboard.press("Tab");
      await place.getByRole("button").focus();
      await place.getByRole("tooltip").waitFor();
      expect(await place.boundingBox()).toEqual(before);
    });
  });

  it("a count and a time keep their width when their digits change", async () => {
    await onSection("pill", async (page) => {
      const count = state(page, "count").locator(".kit-count");
      expect(await style(count, "font-variant-numeric")).toBe("tabular-nums");
      const first = await width(count);
      // 8, 9, 10, 11.
      for (const digits of ["9", "10", "11"]) {
        await state(page, "count").getByRole("button").click();
        expect(await count.textContent()).toBe(`${digits} open gates`);
        expect(await width(count), digits).toBe(first);
      }
    });
    await onSection("data-state", async (page) => {
      const time = state(page, "stale").locator("time");
      expect(await style(time, "font-variant-numeric")).toBe("tabular-nums");
      const [text, first] = [await time.textContent(), await width(time)];
      await state(page, "stale").getByRole("button").click();
      expect(await time.textContent()).not.toBe(text);
      expect(await width(time)).toBe(first);
    });
  });

  it("a button that starts to work keeps its width", async () => {
    await onSection("button", async (page) => {
      const saves = state(page, "turns to loading and back");
      const button = saves.getByRole("button").first();
      const before = await width(button);
      await saves.getByRole("button", { name: "Turn" }).click();
      expect(await button.getAttribute("aria-busy")).toBe("true");
      expect(await width(button)).toBe(before);
    });
  });

  it("what is loaded takes the space that was held for it", async () => {
    await onSection("data-state", async (page) => {
      const view = state(page, "loading").locator("[data-part=view]");
      await view.getByRole("status").waitFor();
      const before = await view.boundingBox();
      await state(page, "loading").getByRole("button").click();
      await view.getByText("Fix login").waitFor();
      expect(await view.boundingBox()).toEqual(before);
    });
  });

  it("a toast that arrives moves none that is there", async () => {
    await onSection("toast", async (page) => {
      await settled(page);
      const show = state(page, "arrives").getByRole("button").first();
      const toasts = page
        .getByRole("region", { name: "Toasts that arrive" })
        .locator(".kit-toast");
      await show.click();
      await toasts.waitFor();
      await settled(page);
      const before = await toasts.last().boundingBox();
      // More than are shown at once: the one that is hidden keeps its place too.
      for (const many of [2, 3, 4, 5, 6]) {
        await show.click();
        await expect.poll(() => toasts.count()).toBe(many);
        expect(await toasts.last().boundingBox()).toEqual(before);
      }
    });
  });

  it("an option card that is chosen has the heavier edge and keeps its size", async () => {
    await onSection("choice", async (page) => {
      const group = state(page, "option card, one selected, rest");
      const card = group.locator("label").nth(1);
      // A click would scroll to it.
      await card.scrollIntoViewIfNeeded();
      const before = await card.boundingBox();
      await card.click();
      expect(await card.boundingBox()).toEqual(before);
      expect(await style(card, "border-top-color", "::after")).toBe(
        await colour(page, "ink-900"),
      );
    });
  });
});
