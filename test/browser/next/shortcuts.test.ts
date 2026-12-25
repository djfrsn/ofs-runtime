/**
 * The keyboard shortcuts of the control room in a real page: the keys are pressed and the address is
 * read, back included. When each key does nothing is in `app/src/shell/shortcuts.test.tsx`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { pathOf, servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const { on, factory } = servedShell();

const leadsTo = (page: Page, address: string) =>
  expect.poll(() => pathOf(page)).toBe(address);

/** The ids of the factories in the order of the sidebar, as the head of each names its pages. */
const factoriesOf = (page: Page) =>
  page.evaluate<string[]>(
    "[...document.querySelectorAll('.shell-head')].map((head) => head.getAttribute('aria-controls').replace('pages-', ''))",
  );

describe("the keyboard shortcuts", () => {
  it.each(["Meta", "Control"])(
    "%s with a key opens its page, and back is one page",
    async (command) => {
      const shop = factory("storefront");
      await on(`/${shop}/metrics`, async (page) => {
        await page
          .locator(".shell-pages a[aria-keyshortcuts]")
          .first()
          .waitFor();
        await settled(page);
        const press = (key: string) => page.keyboard.press(`${command}+${key}`);
        await press("b");
        await leadsTo(page, `/${shop}/blueprint`);
        await press("s");
        await leadsTo(page, `/${shop}/settings`);
        await press("i");
        await leadsTo(page, `/${shop}/inbox`);
        await press("[");
        await leadsTo(page, `/${shop}/settings`);
        // One page and not two: nothing moves after it.
        await settled(page);
        expect(pathOf(page)).toBe(`/${shop}/settings`);
        await press("]");
        await leadsTo(page, `/${shop}/inbox`);
        const ids = (await factoriesOf(page)).slice(0, 9);
        expect(ids.length).toBeGreaterThan(1);
        for (const [at, id] of ids.entries()) {
          await press(`Digit${at + 1}`);
          await leadsTo(page, `/${id}/tasks`);
        }
        const last = ids.at(-1);
        await press("d");
        await leadsTo(page, `/${last}/dashboard`);
        // The Dashboard is of no factory: the one shown last is open.
        await press("s");
        await leadsTo(page, `/${last}/settings`);
      });
    },
  );

  it("works while a toast is shown", async () => {
    await on("/workbench/shell?state=gate-opens", async (page) => {
      await page.locator(".kit-toast").waitFor();
      await page.keyboard.press("Meta+b");
      await page
        .locator(".shell-pages a[aria-current]", { hasText: "Blueprint" })
        .waitFor();
      expect(await page.locator(".kit-toast").count()).toBe(1);
    });
  });

  it("/ goes to the search, where n, / and ? are written; outside it n opens New task", async () => {
    const shop = factory("storefront");
    await on(`/${shop}/tasks`, async (page) => {
      const search = page.getByRole("searchbox", { name: "Search tasks" });
      await search.waitFor();
      await page.keyboard.press("/");
      await page.keyboard.type("n/?");
      expect(await search.inputValue()).toBe("n/?");
      expect(pathOf(page)).toBe(`/${shop}/tasks`);
      expect(await page.getByRole("dialog").count()).toBe(0);
      await search.blur();
      await page.keyboard.press("n");
      await leadsTo(page, `/${shop}/new-task`);
    });
  });

  it("? opens the list, in light and in dark, and Escape gives the focus back", async () => {
    await on(`/${factory("storefront")}/tasks`, async (page) => {
      await settled(page);
      const dashboard = page.getByRole("link", { name: "Dashboard" });
      await dashboard.focus();
      await page.keyboard.press("?");
      const list = page.getByRole("dialog", { name: "Keyboard shortcuts" });
      await list.waitFor();
      expect(await list.locator("dt").count()).toBe(10);
      mkdirSync(SHOTS, { recursive: true });
      await inEachScheme(page, async (colorScheme) => {
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-shortcuts-${colorScheme}.png`),
        });
      });
      await page.keyboard.press("Escape");
      await list.waitFor({ state: "detached" });
      expect(
        await page.evaluate<string>("document.activeElement.textContent"),
      ).toBe("Dashboard");
    });
  });
});
