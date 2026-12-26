// @module-tag ordinary
/**
 * Elapsed time on the page of a task, in a real browser over the made-up server: what only the
 * drawn page shows. The section and the waterfall in every state of the design, in both schemes and
 * in a phone's window; that waiting is told from work without colour; and the keyboard. Pictures go
 * to `test-output/ui-screenshots`. What a press does is in `app/src/pages/task/elapsed.test.tsx`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { expectRing, inEachScheme, settled, style } from "./support.js";

const { on } = servedShell();

const WIDE = { width: 1332, height: 960 };
const PHONE = { width: 390, height: 844 };

const at = (
  state: string,
  size: { width: number; height: number },
  body: (page: Page) => Promise<void>,
) =>
  on(`/workbench/shell?state=task/elapsed-${state}`, async (page) => {
    await page.setViewportSize(size);
    await page.locator("main h1").waitFor();
    await settled(page);
    await body(page);
  });

const card = (page: Page) => page.getByRole("region", { name: "Stages" });
const head = (page: Page) =>
  card(page).getByRole("button", { name: /^Elapsed time/ });
const areas = (page: Page) =>
  card(page)
    .getByRole("group", { name: "Elapsed time by kind" })
    .locator("button");
const strip = (page: Page) => page.locator(".ofs-fall-strip");

/** The page, or one part of it. */
async function shoot(page: Page, name: string, part: Page | Locator = page) {
  mkdirSync(SHOTS, { recursive: true });
  await page.mouse.move(0, 0);
  await inEachScheme(page, async (scheme) => {
    await settled(page);
    await part.screenshot({
      path: join(SHOTS, `next-elapsed-${name}-${scheme}.png`),
    });
  });
}

/** Nothing reaches past the window at its side. */
const fits = (page: Page) =>
  page.evaluate<boolean>(
    "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
  );

it.each([
  "waiting",
  "running",
  "completed",
  "failed",
  "long-approval",
  "older",
])("%s: closed, opened, one area and all areas", async (state) => {
  await at(state, WIDE, async (page) => {
    await shoot(page, `${state}-closed`);
    await head(page).click();
    await shoot(page, `${state}-opened`);
    await shoot(page, `${state}-card`, card(page));
    const evidence = page.getByRole("tab", { name: /^Evidence/ });
    await evidence.click();
    expect(await evidence.getAttribute("aria-selected")).toBe("true");
    await areas(page).first().click();
    await strip(page).waitFor();
    await shoot(page, `${state}-area`);
    await areas(page).first().click();
    await page.getByRole("button", { name: "Close" }).waitFor();
    await shoot(page, `${state}-all`);
    expect(await fits(page)).toBe(true);
  });
});

it("waiting is patterned and work is solid, in the bar and on the axis", async () => {
  await at("completed", WIDE, async (page) => {
    await areas(page).first().click();
    await areas(page).first().click();
    await inEachScheme(page, async () => {
      for (const [kind, isSolid] of [
        ["checks", true],
        ["commands", true],
        ["thinking", true],
        ["machine-wait", false],
        ["forge-wait", false],
        ["approval", false],
      ] as const)
        for (const place of [".ofs-time-section", ".ofs-fall"]) {
          const part = page.locator(`${place} [data-time="${kind}"]`).first();
          expect(
            (await style(part, "background-image")) === "none",
            `${kind} in ${place}`,
          ).toBe(isSolid);
        }
    });
  });
});

it("the keyboard reaches every area, and Enter chooses it and gives the focus to what it shows", async () => {
  await at("completed", WIDE, async (page) => {
    await head(page).focus();
    const names: (string | null)[] = [];
    const count = await areas(page).count();
    for (let n = 0; n < count; n += 1) {
      await page.keyboard.press("Tab");
      const focused = page.locator(":focus");
      await expectRing(focused, page);
      names.push(await focused.getAttribute("aria-label"));
    }
    expect(names).toEqual([
      "Checks, 38m 17s",
      "Commands, 21m 13s",
      "Thinking, 15m 25s",
      "Machine wait, 19m 43s",
      "GitHub wait, 27m 10s",
      "Approval, 7m 43s",
      "Setup, 39s",
    ]);
    await page.keyboard.press("Enter");
    expect(await page.locator(":focus").getAttribute("aria-label")).toBe(
      "Setup, 39s",
    );
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    expect(await page.locator(":focus").getAttribute("aria-label")).toBe(
      "Elapsed time, 2h 10m 10s",
    );
  });
});

it("a stage opened from the card has its bar, its kinds and its attempts", async () => {
  await at("completed", WIDE, async (page) => {
    await card(page)
      .getByRole("button", { name: /^Implement/ })
      .click();
    await page.getByRole("button", { name: /^Attempt 2/ }).click();
    await shoot(page, "stage");
  });
});

it("in a narrow window the card is below the timeline, and its areas do the same", async () => {
  await at("completed", PHONE, async (page) => {
    const list = page.getByRole("region", { name: "Timeline" });
    const over = await list.boundingBox();
    const under = await card(page).boundingBox();
    expect(under?.y).toBeGreaterThanOrEqual(
      (over?.y ?? 0) + (over?.height ?? 0),
    );
    await head(page).click();
    await head(page).scrollIntoViewIfNeeded();
    const row = card(page)
      .getByRole("button", { name: /^Approval/ })
      .last();
    expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await shoot(page, "phone-opened");
    await areas(page).first().click();
    await expect.poll(() => strip(page).isVisible()).toBe(true);
    const shown = await strip(page).boundingBox();
    expect(shown?.y).toBeGreaterThanOrEqual(0);
    expect(shown?.y).toBeLessThan(PHONE.height);
    await shoot(page, "phone-area");
    await strip(page).getByRole("button", { name: "Show all areas" }).click();
    await shoot(page, "phone-all");
    expect(await fits(page)).toBe(true);
    const track = page.locator(".ofs-fall-track").first();
    expect((await track.boundingBox())?.width).toBeGreaterThan(250);
    await strip(page).getByRole("button", { name: "Close" }).click();
    await expect.poll(() => strip(page).count()).toBe(0);
  });
});
