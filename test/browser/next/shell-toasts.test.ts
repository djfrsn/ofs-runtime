// @module-tag ordinary
/**
 * The toast of a gate in a real browser: how long it stays, with the browser's own pointer and
 * focus and a made-up clock. Its rules one by one are in `app/src/shell/gate-news.test.tsx`.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { servedShell } from "./shell-support.js";

const { on } = servedShell();

const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();

/** The frame over its made-up server, once it is live, with a clock that goes only when told. */
const onFrame = (body: (page: Page) => Promise<void>) =>
  on(
    "/workbench/shell?state=live",
    async (page) => {
      await page.clock.runFor(1000);
      await page.locator(".shell-head").first().waitFor();
      await body(page);
    },
    { before: (page) => page.clock.install() },
  );

describe("the toast of a gate", () => {
  it("stays under the pointer and with the keyboard focus, and goes at once when its gate is answered", async () => {
    await onFrame(async (page) => {
      const toast = page.locator(".kit-toast");
      await press(page, "A gate opens");
      await page.clock.runFor(1000);
      await toast.hover();
      await page.clock.runFor(60_000);
      expect(await toast.count()).toBe(1);
      await page.keyboard.press("F6");
      await page.keyboard.press("Tab");
      await page.mouse.move(400, 400);
      await page.clock.runFor(60_000);
      expect(await toast.count()).toBe(1);
      await press(page, "The gate is answered");
      await page.clock.runFor(1000);
      await expect.poll(() => toast.count()).toBe(0);
    });
  });
});
