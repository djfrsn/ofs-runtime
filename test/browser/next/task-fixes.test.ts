// @module-tag ordinary
/**
 * What a person points at, reads and reaches on the page of a task, in a real browser over the
 * made-up server: what leads to a thread, the names that are cut, the height of the timeline in a
 * low window and on a phone, the icons of a row, and a task whose runner is stopped. Pictures of
 * each go to `test-output/ui-screenshots`. What each says and does: the tests beside the page.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { boxOf, servedShell, openActivity } from "./shell-support.js";
import { expectRing, inEachScheme, settled, style } from "./support.js";

const { on } = servedShell();

const OWNER = { width: 1330, height: 665 };
const WIDE = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
/** The least height of the timeline where a person reads it. */
const LEAST = 320;

const at = (
  state: string,
  size: { width: number; height: number },
  body: (page: Page) => Promise<void>,
  options: { clipboard?: boolean } = {},
) =>
  on(
    `/workbench/shell?state=task/${state}`,
    async (page) => {
      await page.setViewportSize(size);
      await page.locator("main h1").waitFor();
      await settled(page);
      await body(page);
    },
    options,
  );

async function shoot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  await inEachScheme(page, async (scheme) => {
    await settled(page);
    await page.screenshot({
      path: join(SHOTS, `next-fixes-${name}-${scheme}.png`),
    });
  });
  await page.emulateMedia({ colorScheme: "light" });
  await settled(page);
}

/** How high the window is with all of its rows in sight. */
const allOf = (page: Page) =>
  page.evaluate<number>("document.querySelector('.ofs-window').scrollHeight");

/** The part of the window that is drawn between the top bar and what is docked under it. */
async function inSight(page: Page, docked: string) {
  const area = await boxOf(page, ".ofs-window");
  const around = await boxOf(page, ".shell-page");
  const box = await boxOf(page, docked);
  const from = Math.max(area.y, around.y);
  return Math.min(area.y + area.height, box.y) - from;
}

const scrollTo = async (page: Page, end: "start" | "end") => {
  await page.evaluate(
    `(() => { const e = document.querySelector('.shell-page'); e.scrollTop = ${end === "end" ? "e.scrollHeight" : 0}; })()`,
  );
  await settled(page);
};

async function expectDocked(page: Page, docked: string, height: number) {
  const box = await boxOf(page, docked);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
}

const underlined = (part: Locator) =>
  style(part, "text-decoration-line").then((line) => line === "underline");

describe("the timeline in a low window", () => {
  it.each([
    ["window-rounds", ".ofs-composer"],
    ["running", ".ofs-composer"],
    ["complete", ".ofs-composer"],
    ["question-ship", ".ofs-question"],
    ["waiting", ".ofs-question"],
  ])(
    "%s: it is at least 320 px or as high as its rows, the page scrolls to all of it, and %s stays in sight",
    async (state, docked) => {
      await at(state, OWNER, async (page) => {
        const { height } = await boxOf(page, ".ofs-window");
        // A question stands right under rows that are lower than that.
        if (docked !== ".ofs-question" || height < (await allOf(page)))
          expect(height).toBeGreaterThanOrEqual(LEAST);
        await expectDocked(page, docked, OWNER.height);
        await shoot(page, `low-${state}`);
        // Nothing of it is over the page's start before, nor under the box at its end.
        const start = await boxOf(page, ".ofs-window");
        const frame = await boxOf(page, ".shell-page");
        expect(start.y).toBeGreaterThanOrEqual(frame.y);
        await scrollTo(page, "end");
        await expectDocked(page, docked, OWNER.height);
        await shoot(page, `low-${state}-end`);
        const area = await boxOf(page, ".ofs-window");
        const dock = await boxOf(page, docked);
        expect(area.y + area.height).toBeLessThanOrEqual(dock.y + 1);
        expect(await inSight(page, docked)).toBeGreaterThan(100);
      });
    },
  );

  it("the box of a message keeps its glow while the focus is in it", async () => {
    await at("running", OWNER, async (page) => {
      const box = page.locator(".ofs-reply");
      const calm = await style(box, "box-shadow");
      await box.locator("textarea").focus();
      await settled(page);
      const glow = await style(box, "box-shadow");
      expect(glow).not.toBe(calm);
      // What hides the rows behind it is there still.
      expect(glow).toContain("0px 32px 0px 0px");
    });
  });

  it("no line is drawn between the timeline and the box under it", async () => {
    for (const state of ["window-rounds", "waiting"])
      await at(state, WIDE, async (page) => {
        const area = page.locator(".ofs-window");
        await area.hover();
        await page.mouse.wheel(0, -300);
        await settled(page);
        for (const side of ["top", "bottom"])
          expect(await style(area, `border-${side}-width`)).toBe("0px");
        const box = page.locator(".ofs-composer, .ofs-question").first();
        expect(await style(box.locator("xpath=.."), "border-top-width")).toBe(
          "0px",
        );
        await shoot(page, `no-line-${state}`);
      });
  });

  it("on a phone the question is answered at once, part of the timeline is in sight and all of it is reached", async () => {
    await at("waiting", PHONE, async (page) => {
      await expectDocked(page, ".ofs-question", PHONE.height);
      expect(await inSight(page, ".ofs-question")).toBeGreaterThan(100);
      for (const answer of await page
        .locator(".ofs-question-answers .kit-button")
        .all())
        expect((await answer.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await shoot(page, "phone-waiting");
      await scrollTo(page, "end");
      const area = await boxOf(page, ".ofs-window");
      const dock = await boxOf(page, ".ofs-question");
      expect(area.y + area.height).toBeLessThanOrEqual(dock.y + 1);
      await page.getByRole("button", { name: "Details" }).click();
      await settled(page);
      expect((await boxOf(page, ".ofs-question-rows")).height).toBeGreaterThan(
        50,
      );
      await expectDocked(page, ".ofs-question", PHONE.height);
      await shoot(page, "phone-waiting-details");
    });
  });
});

describe("what leads on", () => {
  it("the title Stages, a stage's words and its worker's name look like links on hover and focus", async () => {
    await at("running", WIDE, async (page) => {
      const row = page.locator(".ofs-stage-row").last();
      const links = [
        page.getByRole("link", { name: "Stages", exact: true }),
        row.locator("a.ofs-stage-said"),
        page.locator(".ofs-stage-worker a"),
      ];
      for (const [n, link] of links.entries()) {
        // All of a worker's row is its link, and its name is what is underlined.
        const words = n === 2 ? link.locator(".ofs-stage-worker-name") : link;
        expect(await underlined(words)).toBe(false);
        await link.hover();
        expect(await underlined(words)).toBe(true);
        await shoot(page, `link-${n}-hover`);
        await page.mouse.move(0, 0);
        await page.keyboard.press("Tab");
        await link.focus();
        await settled(page);
        await expectRing(link, page);
        await shoot(page, `link-${n}-focus`);
        // The card of what has the focus lies over the row under it.
        await page.keyboard.press("Escape");
        await page.getByRole("tooltip").waitFor({ state: "detached" });
      }
    });
  });

  it("a stage without a worker shows no link where a person points", async () => {
    await at("held", WIDE, async (page) => {
      const said = page.locator(".ofs-stage-row .ofs-stage-said").last();
      await said.hover();
      expect(await underlined(said)).toBe(false);
      expect(await style(said, "cursor")).not.toBe("pointer");
      await shoot(page, "no-link");
    });
  });

  it("a press beside the link closes and opens the row, by pointer and by keyboard", async () => {
    await at("running", WIDE, async (page) => {
      const fold = page.locator(".ofs-stage-fold").last();
      const box = await page.locator(".ofs-stage-row").last().boundingBox();
      const address = page.url();
      const press = () =>
        page.mouse.click(
          (box?.x ?? 0) + 12,
          (box?.y ?? 0) + (box?.height ?? 0) / 2,
        );
      await press();
      expect(await fold.getAttribute("aria-expanded")).toBe("false");
      await settled(page);
      await shoot(page, "row-closed");
      await fold.focus();
      await page.keyboard.press("Enter");
      expect(await fold.getAttribute("aria-expanded")).toBe("true");
      expect(page.url()).toBe(address);
    });
  });
});

describe("Metadata", () => {
  it.each([
    ["wide", WIDE],
    ["phone", PHONE],
  ])(
    "%s: a long branch is one line that ends with the task's id, whole on focus, and copied whole",
    async (name, size) => {
      await at(
        "first-turn",
        size,
        async (page) => {
          await page.getByRole("tab", { name: "Metadata" }).click();
          const named = page.locator(".ofs-fact-name").first();
          await named.scrollIntoViewIfNeeded();
          await settled(page);
          const [start, end] = await named.locator("code > span").all();
          const [a, b] = [await start?.boundingBox(), await end?.boundingBox()];
          expect(a?.y).toBe(b?.y);
          expect(
            await end?.evaluate(
              (part): boolean => part.scrollWidth <= part.clientWidth + 1,
            ),
          ).toBe(true);
          expect(await end?.innerText()).toBe("t-first1");
          const tip = page.getByRole("tooltip");
          await page.keyboard.press("Tab");
          await named.locator("code").focus();
          await expect
            .poll(() => tip.innerText())
            .toBe("ofs/X-search-index-that-is-built-at-night-t-first1");
          await shoot(page, `branch-${name}`);
          await named.getByRole("button").click();
          await expect
            .poll(() => named.getByRole("status").textContent())
            .toBe("Copied");
          await shoot(page, `branch-${name}-copied`);
          expect(
            await page.evaluate<string>("navigator.clipboard.readText()"),
          ).toBe("ofs/X-search-index-that-is-built-at-night-t-first1");
        },
        { clipboard: true },
      );
    },
  );

  it("a task without artifacts says so", async () => {
    await at("first-turn", WIDE, async (page) => {
      await page.getByRole("tab", { name: "Artifacts" }).click();
      await page.getByText("No artifacts", { exact: true }).waitFor();
      await shoot(page, "no-artifacts");
    });
  });
});

describe("the actions of a row", () => {
  it("are icons that say their names on hover and focus, and leave the words of the row readable", async () => {
    await at("visit", WIDE, async (page) => {
      await openActivity(page);
      const row = page
        .locator(".ofs-activity-row", {
          has: page.getByRole("button", { name: /^Prompt of/ }),
        })
        .first();
      await row.scrollIntoViewIfNeeded();
      await row.hover();
      await settled(page);
      await shoot(page, "row-actions");
      const buttons = await row
        .locator(".ofs-activity-actions .ofs-activity-button")
        .all();
      expect(buttons).toHaveLength(4);
      const names = ["Prompt", "Reply", "Copy link", "View JSON"];
      for (const [n, button] of buttons.entries()) {
        // Off the row first: from one to the next a tooltip waits for where the pointer goes.
        await page.mouse.move(0, 0);
        await row.hover({ position: { x: 20, y: 10 } });
        await button.hover();
        await expect
          .poll(() => row.getByRole("tooltip").allInnerTexts())
          .toEqual([names[n]]);
      }
      await shoot(page, "row-actions-hover");
      await page.mouse.move(0, 0);
      await buttons[0]?.focus();
      await page.keyboard.press("Tab");
      await settled(page);
      if (buttons[1] !== undefined) await expectRing(buttons[1], page);
      await shoot(page, "row-actions-focus");
    });
  });

  it("on a phone each is as large as a finger needs", async () => {
    await at("visit", PHONE, async (page) => {
      await openActivity(page);
      const button = page.getByRole("button", { name: /^Prompt of/ }).first();
      await button.scrollIntoViewIfNeeded();
      await settled(page);
      const box = await button.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
      await shoot(page, "row-actions-phone");
    });
  });
});

const moving = (page: Page) =>
  page.evaluate<number>(
    "document.querySelector('main').getAnimations({ subtree: true }).filter((a) => a.effect.getComputedTiming().iterations === Infinity).length",
  );

describe("a task whose runner is stopped", () => {
  it.each([
    ["wide", WIDE],
    ["phone", PHONE],
  ])(
    "%s: its page says Paused, and nothing on it moves",
    async (name, size) => {
      await at("paused", size, async (page) => {
        expect(await page.locator("main").innerText()).not.toContain("Running");
        expect(await moving(page)).toBe(0);
        await page
          .getByRole("region", { name: "Runner stopped" })
          .getByRole("button", { name: "Start runner" })
          .waitFor();
        await shoot(page, `paused-${name}`);
      });
    },
  );
});
