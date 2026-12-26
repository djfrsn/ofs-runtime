/**
 * The window a task's timeline scrolls in, in a real browser over the made-up server: what stays in
 * place while it is scrolled, who scrolled up while rows arrive, the way to an earlier stage and
 * back, the request over it, a phone, and all of it by the keyboard. Pictures of each go to
 * `test-output/ui-screenshots`. Every test ends by checking that no policy was violated.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { expectRing, inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

const WIDE = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

const at = (
  size: { width: number; height: number },
  body: (page: Page) => Promise<void>,
) =>
  on("/workbench/shell?state=task/window-rounds", async (page) => {
    await page.setViewportSize(size);
    await page.locator("main h1").waitFor();
    await settled(page);
    await body(page);
  });

const area = (page: Page) => page.getByRole("region", { name: "Timeline" });
const newest = (page: Page) => page.locator(".ofs-window-newest");
const step = (page: Page, name: RegExp) =>
  page.getByRole("region", { name: "Stages" }).getByRole("button", { name });

const earlierRow = (page: Page) => page.locator(".ofs-stages-before button");
const stageRows = (page: Page) => page.locator(".ofs-stage-row");
const newestAt = async (page: Page) =>
  (await stageRows(page).last().boundingBox())?.y;

/** A number of the element that is the window or the page area. */
const measure = (page: Page, part: string, words: string) =>
  page.evaluate<number>(
    `((one) => Math.round(${words}))(document.querySelector('${part}'))`,
  );
/** How far the window is from its end, in pixels. */
const left = (page: Page) =>
  measure(
    page,
    ".ofs-window",
    "one.scrollHeight - one.scrollTop - one.clientHeight",
  );
const top = (page: Page) => measure(page, ".ofs-window", "one.scrollTop");

const boxesOf = (page: Page, parts: string) =>
  page.evaluate<string[]>(
    `[...document.querySelectorAll('${parts}')].map((one) => { const { x, y, width, height } = one.getBoundingClientRect(); return [x, y, width, height].join(' '); })`,
  );

/** Goes on with the Tab key until the focus is on it. */
async function reach(page: Page, what: string) {
  for (let presses = 0; presses < 60; presses += 1) {
    await page.keyboard.press("Tab");
    if (
      await page.evaluate<boolean>(`document.activeElement.matches('${what}')`)
    )
      return;
  }
  throw new Error(`the keyboard does not reach ${what}`);
}

async function wheel(page: Page, by: number) {
  await area(page).hover();
  await page.mouse.wheel(0, by);
  await settled(page);
}

/** What must not move: the title, the right column and the message box. */
const STILL =
  "main h1, .ofs-request-line, .ofs-record-page-side .ofs-side-card, .ofs-composer";

async function shoot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  await inEachScheme(page, async (scheme) => {
    await settled(page);
    await page.screenshot({
      path: join(SHOTS, `next-window-${name}-${scheme}.png`),
    });
    await page.evaluate(AXE);
    expect(
      await page.evaluate<string[]>(
        "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
      ),
    ).toEqual([]);
  });
}

/** The row of the first stage that was opened is at the start of the window. */
async function expectFirstOpened(page: Page) {
  const box = await area(page).boundingBox();
  const row = await page
    .locator('.ofs-stage-row:has([aria-expanded="true"])')
    .first()
    .boundingBox();
  expect(row?.y).toBeGreaterThanOrEqual(box?.y ?? 0);
  expect(row?.y).toBeLessThan((box?.y ?? 0) + 100);
}

describe("the window of a task's timeline", () => {
  it("opens at its newest row, and scrolling it moves nothing else of the page", async () => {
    await at(WIDE, async (page) => {
      expect(await left(page)).toBeLessThanOrEqual(1);
      expect(await newest(page).count()).toBe(0);
      await shoot(page, "opens");
      const was = await boxesOf(page, STILL);
      expect(was).toHaveLength(5);
      await wheel(page, -5000);
      expect(await top(page)).toBe(0);
      // Further than its start: nor does the page take the rest of the turn.
      await wheel(page, -500);
      await wheel(page, 5000);
      await wheel(page, 500);
      expect(await left(page)).toBeLessThanOrEqual(1);
      expect(await boxesOf(page, STILL)).toEqual(was);
      expect(
        await measure(
          page,
          ".shell-page",
          "one.scrollHeight - one.clientHeight",
        ),
      ).toBe(0);
    });
  });

  it("facts higher than the page scroll by themselves, and the message box stays in sight", async () => {
    await on("/workbench/shell?state=task/complete", async (page) => {
      await page.setViewportSize(WIDE);
      await page.locator("main h1").waitFor();
      // Higher than the page, however many cards the facts of a task have.
      await page
        .locator(".ofs-record-page-side .ofs-side-card")
        .first()
        .evaluate((card, least) => {
          card.style.minHeight = `${least}px`;
        }, WIDE.height);
      await settled(page);
      const beyond = (part: string) =>
        measure(page, part, "one.scrollHeight - one.clientHeight");
      expect(await beyond(".ofs-record-page-side")).toBeGreaterThan(0);
      expect(await beyond(".shell-page")).toBe(0);
    });
  });

  it("leaves who scrolled up where they are when three rows come, says so, and leads to the newest", async () => {
    await at(WIDE, async (page) => {
      await wheel(page, -250);
      const row = page.locator(".ofs-stages > li").nth(8);
      const was = await row.boundingBox();
      expect(await newest(page).textContent()).toBe("Go to the newest");
      await page.getByRole("textbox", { name: /^Message to/ }).fill("Go on");
      await page.getByRole("button", { name: "Send the message" }).click();
      await expect
        .poll(() => newest(page).textContent())
        .toBe("3 new: go to the newest");
      await settled(page);
      expect((await row.boundingBox())?.y).toBe(was?.y);
      await shoot(page, "three-new");
      await newest(page).click();
      await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
      await expect.poll(() => newest(page).count()).toBe(0);
    });
  });

  it("opens an earlier stage from the path, in view", async () => {
    await at(WIDE, async (page) => {
      await step(page, /more stages/).click();
      await step(page, /^Review/).click();
      await settled(page);
      await expectFirstOpened(page);
      await shoot(page, "earlier");
    });
  });

  it("a link to an earlier stage opens the page there", async () => {
    await on("/workbench/shell?state=task/stage-open", async (page) => {
      await page.setViewportSize({ width: 1440, height: 700 });
      await page.locator("main h1").waitFor();
      await settled(page);
      await expectFirstOpened(page);
      expect(await page.locator(".ofs-block").count()).toBe(2);
    });
  });

  it("opens the request over the timeline, as wide as the column, and nothing moves", async () => {
    await at(WIDE, async (page) => {
      const was = await boxesOf(page, `${STILL}, .ofs-window`);
      await page.locator(".ofs-request-line").click();
      await settled(page);
      expect(await boxesOf(page, `${STILL}, .ofs-window`)).toEqual(was);
      const line = await page.locator(".ofs-request-line").boundingBox();
      const whole = await page.locator(".ofs-request-whole").boundingBox();
      expect(whole?.width).toBe(line?.width);
      await shoot(page, "request");
      await page.keyboard.press("Escape");
      expect(await page.locator(".ofs-request-whole").count()).toBe(0);
      await expectRing(page.locator(".ofs-request-line"), page);
    });
  });
});

describe("the row of the earlier stages", () => {
  it("the earlier stages over a stage shorter than the window are in sight, with the row that was pressed", async () => {
    await on("/workbench/shell?state=task/running", async (page) => {
      await page.setViewportSize(WIDE);
      await page.locator("main h1").waitFor();
      await settled(page);
      const was = await newestAt(page);
      await shoot(page, "earlier-closed");
      await earlierRow(page).click();
      expect(await stageRows(page).count()).toBe(3);
      await settled(page);
      const isSeen = (selector: string) =>
        page.evaluate<boolean>(
          `(() => { const one = document.querySelector('${selector}'); const row = one.getBoundingClientRect(); const box = one.closest('.ofs-window').getBoundingClientRect(); return row.top >= box.top && row.bottom <= box.bottom; })()`,
        );
      expect(await isSeen(".ofs-stages-before button")).toBe(true);
      expect(await isSeen(".ofs-stage-row")).toBe(true);
      await shoot(page, "earlier-open");
      // Taken away from the path, they leave no room behind that the newest is out of sight in.
      await step(page, /^Plan/).click();
      await step(page, /^Implement/).click();
      await settled(page);
      expect(await stageRows(page).count()).toBe(1);
      expect(await newestAt(page)).toBe(was);
      expect(await left(page)).toBeLessThanOrEqual(1);
    });
  });

  it("by the keyboard the row over a long stage opens and closes, and the stage under it stays", async () => {
    await at(WIDE, async (page) => {
      await page.getByRole("tab", { name: "Timeline" }).focus();
      await reach(page, ".ofs-window");
      await reach(page, ".ofs-stages-before button");
      await settled(page);
      await expectRing(earlierRow(page), page, "::after");
      const was = await newestAt(page);
      await page.keyboard.press("Enter");
      await settled(page);
      expect(await stageRows(page).count()).toBe(8);
      expect(await earlierRow(page).getAttribute("aria-expanded")).toBe("true");
      expect(await newestAt(page)).toBe(was);
      await page.keyboard.press("Enter");
      await settled(page);
      expect(await stageRows(page).count()).toBe(1);
      expect(await earlierRow(page).getAttribute("aria-expanded")).toBe(
        "false",
      );
      expect(await newestAt(page)).toBe(was);
      await expectRing(earlierRow(page), page, "::after");
    });
  });
});

describe("the window on a phone, by the keyboard and with less movement", () => {
  it("on a phone the earlier stages are one closed row, and nothing scrolls sideways", async () => {
    await at(PHONE, async (page) => {
      await wheel(page, -5000);
      const line = page.getByRole("button", { name: "7 earlier stages" });
      await expect.poll(() => line.isVisible()).toBe(true);
      expect(await line.getAttribute("aria-expanded")).toBe("false");
      await shoot(page, "phone");
      const wider = () =>
        page.evaluate<string[]>(
          "[document.documentElement, ...document.querySelectorAll('main, .ofs-window')].filter((one) => one.scrollWidth > one.clientWidth).map((one) => one.className)",
        );
      expect(await wider()).toEqual([]);
      await line.click();
      await settled(page);
      expect(await page.locator(".ofs-stage-row").count()).toBe(8);
      expect(await wider()).toEqual([]);
      await shoot(page, "phone-earlier");
    });
  });

  it("by the keyboard: the window scrolls, and the button and the path are reached after it", async () => {
    await at(WIDE, async (page) => {
      await page.getByRole("tab", { name: "Timeline" }).focus();
      await reach(page, ".ofs-window");
      await expectRing(area(page), page);
      await page.keyboard.press("Home");
      await expect.poll(() => top(page)).toBe(0);
      await reach(page, ".ofs-window-newest");
      await expectRing(newest(page), page);
      await shoot(page, "keyboard");
      await page.keyboard.press("Enter");
      await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
      await expectRing(area(page), page);
      await reach(page, "button.ofs-path-step");
    });
  });

  it("with less movement the button is at the newest at once", async () => {
    await at(WIDE, async (page) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await wheel(page, -5000);
      await newest(page).click();
      expect(await left(page)).toBeLessThanOrEqual(1);
    });
  });
});
