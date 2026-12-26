// @module-tag ordinary
/**
 * The box of a message in a real browser, over the made-up server: the menu of the task's workers
 * on the name, by the pointer and by the keyboard, and the switch that says when a message is sent,
 * in light and in dark, at a wide window and at a phone's. Every test ends by checking that the
 * policy was not violated. Each state is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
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

const SIZES = {
  wide: { width: 1332, height: 900 },
  phone: { width: 390, height: 844 },
} as const;

const inEachWidth = async (
  name: string,
  body: (page: Page, width: keyof typeof SIZES) => Promise<void>,
) => {
  for (const width of ["wide", "phone"] as const)
    await on(
      `/workbench/shell?state=task/${name}`,
      async (page) => {
        await page.locator(".ofs-reply").waitFor();
        await settled(page);
        await body(page, width);
      },
      { before: (page) => page.setViewportSize(SIZES[width]) },
    );
};

/** A picture in light and in dark, and what axe says of each. */
async function look(page: Page, name: string): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(AXE);
  await inEachScheme(page, async (scheme) => {
    await settled(page);
    await page.screenshot({
      path: join(SHOTS, `next-reply-${name}-${scheme}.png`),
    });
    expect(
      await page.evaluate<string[]>(
        "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
      ),
    ).toEqual([]);
  });
}

const chip = (page: Page) => page.getByRole("button", { name: /^To / });
const during = (page: Page) =>
  page.getByRole("switch", { name: "Send during the turn" });

describe("the box of a message to a worker", () => {
  it("its name is a menu as wide as the box, wholly in sight, and the words have the focus once one is chosen", async () => {
    await inEachWidth("message-sent", async (page, width) => {
      await chip(page).focus();
      await expectRing(chip(page), page);
      await page.keyboard.press("Enter");
      const menu = page.getByRole("menu");
      await menu.waitFor();
      await settled(page);
      const [list, box] = [
        await menu.boundingBox(),
        await page.locator(".ofs-reply").boundingBox(),
      ];
      expect(list?.width).toBeCloseTo(box?.width ?? 0, 0);
      expect(list?.y).toBeGreaterThanOrEqual(0);
      expect((list?.y ?? 0) + (list?.height ?? 0)).toBeLessThanOrEqual(
        SIZES[width].height,
      );
      await look(page, `menu-${width}`);
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "detached" });
      await chip(page).and(page.locator(":focus")).waitFor();
      await page.keyboard.press("Enter");
      const reviewer = page.getByRole("menuitemradio", {
        name: /^Review worker/,
      });
      await menu.waitFor();
      await page.keyboard.type("rev");
      await expect
        .poll(() => reviewer.getAttribute("data-highlighted"))
        .not.toBeNull();
      await page.keyboard.press("Enter");
      const words = page.getByRole("textbox", {
        name: "Message to Review worker",
      });
      await words.and(page.locator(":focus")).waitFor();
      await look(page, `reviewer-${width}`);
    });
  });

  it("the switch says when the message is sent, on hover and on focus, and why it cannot be turned on", async () => {
    await inEachWidth("message-sent", async (page, width) => {
      const tip = page.getByRole("tooltip");
      await during(page).hover();
      await expect.poll(() => tip.innerText()).toBe("Sent into this turn");
      await look(page, `into-${width}`);
      await during(page).click();
      await expect.poll(() => tip.innerText()).toBe("Sent when this turn ends");
      await look(page, `held-${width}`);
      await chip(page).click();
      await page.getByRole("menuitemradio", { name: /^Review worker/ }).click();
      await tip.waitFor({ state: "detached" });
      // From the words, by the keyboard alone.
      await page.keyboard.press("Tab");
      await expectRing(during(page), page);
      await expect
        .poll(() => tip.innerText())
        .toBe(
          "Review worker isn't working now: sent at its first turn, in Review",
        );
      await page.keyboard.press("Space");
      expect(await during(page).getAttribute("aria-checked")).toBe("false");
      await look(page, `cannot-${width}`);
    });
  });

  it("a message says that its worker isn't working, that it waits for the turn's end, and that it was not delivered", async () => {
    for (const [state, words] of [
      ["message-not-working", "waiting · Review worker isn't working now"],
      ["message-held", "waiting for the turn to end"],
      ["message-never", "not delivered, the task ended"],
    ] as const)
      await inEachWidth(state, async (page, width) => {
        await page
          .locator(".ofs-message")
          .filter({ hasText: words })
          .last()
          .waitFor();
        await look(page, `${state}-${width}`);
      });
  });
});
