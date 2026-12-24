/**
 * The controls of the new control room by keyboard alone, in a real browser: each is reached with
 * the ring of the token around it and is large enough to hit, and each does what it is for.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SECTIONS } from "./sections.js";
import { colour, servedSections, settled, state } from "./support.js";

const onSection = servedSections();

interface Stop {
  id: string;
  ring: string;
  hit: number;
}

/** Goes to the next control and says what is drawn around it; null once none is left. */
const nextStop = async (page: Page): Promise<Stop | null> => {
  await page.keyboard.press("Tab");
  return page.evaluate<Stop | null>(`(() => {
    const at = document.activeElement;
    if (at === null || at === document.body || at.dataset.stop) return null;
    at.dataset.stop = 'seen';
    if (at.hasAttribute('data-base-ui-focus-guard')) return { id: 'guard', ring: '', hit: 0 };
    const drawn = at.closest('.kit-card') ?? at;
    const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(drawn);
    const box = (at.closest('label') ?? at).getBoundingClientRect();
    return { id: at.tagName + ' ' + (at.getAttribute('aria-label') ?? at.textContent), ring: [outlineWidth, outlineStyle, outlineColor].join(' '), hit: Math.min(box.width, box.height) };
  })()`);
};

/** The ring around what has the focus. */
const ringOf = (page: Page) =>
  page.evaluate<string>(
    "(() => { const s = getComputedStyle(document.activeElement); return s.outlineWidth + ' ' + s.outlineStyle; })()",
  );

const focusedText = (page: Page) =>
  page.evaluate<string>("document.activeElement.textContent");

describe("each control", () => {
  it.each(["button", "field", "choice", "tabs", "tooltip", "command"])(
    "%s: is reached, with the ring of the token and 28 pixels to hit",
    async (id) => {
      await onSection(id, async (page) => {
        const ring = `2px solid ${await colour(page, "accent")}`;
        let stops = 0;
        for (;;) {
          const stop = await nextStop(page);
          if (stop === null) break;
          if (stop.id === "guard") continue;
          stops += 1;
          expect(stop.ring, stop.id).toBe(ring);
          expect(stop.hit, stop.id).toBeGreaterThanOrEqual(28);
        }
        const missed = await page.evaluate<string[]>(
          "[...document.querySelectorAll('.bench-component :is(button, input, textarea):not(:disabled, [type=radio], [role=tab], [aria-disabled=true])')].filter((e) => !e.dataset.stop).map((e) => e.outerHTML)",
        );
        expect(missed).toEqual([]);
        expect(stops).toBeGreaterThan(10);
      });
    },
  );

  /**
   * Also those a Tab does not stop at. A test for each section, not one for all of them: the one
   * test took 50 of its 60 seconds on CI with 115 sections, and each new section added to it.
   */
  it.each(SECTIONS)("of $id is at least 28 pixels", async ({ id }) => {
    await onSection(id, async (page) => {
      // What rises into place is moved by a transform, and the box of what is moved is a
      // fraction of a pixel off its size (27.99994 for 28) until it has come to rest.
      await settled(page);
      const small = await page.evaluate<string[]>(
        `[...document.querySelectorAll('.bench-component :is(button, input:not([aria-hidden=true]), textarea, [role=option])')]
            .map((e) => ({ e, box: (e.closest('label') ?? e).getBoundingClientRect() }))
            .filter(({ box }) => box.width < 28 || box.height < 28).map(({ e }) => e.outerHTML)`,
      );
      expect(small, id).toEqual([]);
    });
  });
});

describe("what is chosen", () => {
  it("a switch, a checkbox, radio buttons and option cards", async () => {
    await onSection("choice", async (page) => {
      const toggle = state(page, "switch off, rest").getByRole("switch");
      await toggle.focus();
      await page.keyboard.press("Space");
      expect(await toggle.isChecked()).toBe(true);
      const box = state(page, "checkbox, rest").getByRole("checkbox");
      await box.focus();
      await page.keyboard.press("Space");
      expect(await box.isChecked()).toBe(true);
      for (const of of ["radio", "option card"]) {
        const group = state(page, `${of}, one selected, rest`);
        await group.getByRole("radio", { name: "Ask first" }).focus();
        await page.keyboard.press("ArrowDown");
        const next = group.getByRole("radio", { name: "Go on" });
        expect(await next.isChecked(), of).toBe(true);
      }
    });
  });

  it("tabs: the arrow keys move and show", async () => {
    await onSection("tabs", async (page) => {
      for (const look of ["underline", "pill"]) {
        const tabs = state(page, `${look}, one selected, rest`);
        await tabs.getByRole("tab", { name: "Log" }).focus();
        await page.keyboard.press("ArrowRight");
        await tabs.getByText("What it changed.").waitFor();
        expect(await ringOf(page)).toBe("2px solid");
        await page.keyboard.press("ArrowLeft");
        await tabs.getByText("What the stage did.").waitFor();
      }
    });
  });

  it("a select opens, moves, chooses, and Escape changes nothing", async () => {
    await onSection("select", async (page) => {
      const control = state(page, "select, rest").getByRole("combobox");
      await control.focus();
      expect(await ringOf(page)).toBe("2px solid");
      await page.keyboard.press("Enter");
      const list = state(page, "select, rest").getByRole("listbox");
      await list.getByRole("option", { name: "Low" }).waitFor();
      // The chosen one is marked and has the focus first; the next is the one under it.
      await list.locator("[data-highlighted]", { hasText: "High" }).waitFor();
      await expect.poll(() => focusedText(page)).toBe("High");
      // Base UI follows the arrow keys from the frame after it has moved the focus.
      await page.evaluate(
        "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))",
      );
      await page.keyboard.press("ArrowDown");
      await expect.poll(() => focusedText(page)).toBe("Low");
      expect(await ringOf(page)).toBe("2px solid");
      await page.keyboard.press("Enter");
      await list.waitFor({ state: "detached" });
      expect(await control.textContent()).toBe("Low");
      await page.keyboard.press("Enter");
      await list.waitFor();
      await page.keyboard.press("Escape");
      await list.waitFor({ state: "detached" });
      expect(await control.textContent()).toBe("Low");
    });
  });
});

describe("what is opened and closed", () => {
  it("a tooltip is shown on focus, and Escape hides it", async () => {
    await onSection("tooltip", async (page) => {
      const button = state(page, "closed").getByRole("button");
      const tip = state(page, "closed").getByRole("tooltip");
      expect(await tip.count()).toBe(0);
      await page.keyboard.press("Tab");
      await button.focus();
      await tip.waitFor();
      expect(await button.getAttribute("aria-describedby")).toBe(
        await tip.getAttribute("id"),
      );
      await page.keyboard.press("Escape");
      await tip.waitFor({ state: "detached" });
    });
  });

  it.each([
    { id: "popover", name: "Filter the tasks" },
    { id: "dialog", name: "Cancel this task?" },
  ])(
    "a $id: the focus goes in, Escape closes, the focus returns",
    async ({ id, name }) => {
      await onSection(id, async (page) => {
        const opener = state(page, "closed").getByRole("button");
        await opener.focus();
        await page.keyboard.press("Enter");
        const popup = page.getByRole("dialog", { name });
        await popup.waitFor();
        const inside = popup.and(page.locator(":focus-within"));
        await expect.poll(() => inside.count()).toBe(1);
        expect(await ringOf(page)).toBe("2px solid");
        if (id === "dialog")
          // Three buttons: more steps than that would leave it if it did not hold the focus.
          for (let step = 0; step < 7; step++) {
            await page.keyboard.press("Tab");
            await expect.poll(() => inside.count()).toBe(1);
          }
        await page.keyboard.press("Escape");
        await popup.waitFor({ state: "detached" });
        await expect
          .poll(() => opener.and(page.locator(":focus")).count())
          .toBe(1);
      });
    },
  );

  it("a toast is closed", async () => {
    await onSection("toast", async (page) => {
      await state(page, "arrives").getByRole("button").focus();
      await page.keyboard.press("Enter");
      const list = page.getByRole("region", { name: "Toasts that arrive" });
      const toast = list.getByText("The task is saved");
      await toast.waitFor();
      await list.getByRole("button", { name: "Close" }).focus();
      expect(await ringOf(page)).toBe("2px solid");
      await page.keyboard.press("Enter");
      await toast.waitFor({ state: "detached" });
    });
  });
});

it("a command is copied, says so for 2 seconds, and nothing moves", async () => {
  await onSection(
    "command",
    async (page) => {
      const copy = state(page, "command, rest").getByRole("button");
      const before = await copy.boundingBox();
      await copy.focus();
      await page.keyboard.press("Enter");
      await expect.poll(() => copy.innerText()).toContain("Copied");
      const said = Date.now();
      expect(await copy.boundingBox()).toEqual(before);
      expect(await page.evaluate("navigator.clipboard.readText()")).toBe(
        "ofs watch t-12",
      );
      await expect
        .poll(() => copy.innerText(), { timeout: 10_000 })
        .not.toContain("Copied");
      expect(Date.now() - said).toBeGreaterThan(1500);
      expect(await copy.boundingBox()).toEqual(before);
    },
    { clipboard: true },
  );
});
