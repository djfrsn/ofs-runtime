/**
 * The control room's frame over a real server and the fixture home: where the page is scrolled and
 * has the focus as the reader moves, the navigation by keyboard alone, and what an event of the
 * stream changes. Which address leads where and what the frame says are tested in `app/src/shell/`.
 * Every test ends by checking that the policy was not violated and that no request of the page was
 * anything but a GET (`shell-support.ts`). Its states are in `shell-states.test.ts`, its rows and
 * its layout under the pointer are in `shell-motion.test.ts`.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { OverviewResponse } from "../../../src/ui/server/api-types.js";
import { appendError, taskId } from "./fixture.js";
import { boxOf, framed, pathOf, servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on, served, factory } = servedShell();

/** The pages of a factory, as the sidebar lists them. */
const pagesOf = (page: Page, name: string) =>
  page.getByRole("navigation", { name, exact: true });

const title = (page: Page) => page.getByRole("heading", { level: 1 });

/** Tab until the element that has the focus holds the words, at most as often as there are stops. */
async function tabTo(page: Page, words: string): Promise<void> {
  for (let stops = 0; stops < 60; stops += 1) {
    await page.keyboard.press("Tab");
    const text = await page.evaluate<string>(
      "document.activeElement?.querySelector('.kit-nav-label, .shell-head-name')?.textContent ?? document.activeElement?.getAttribute('aria-label') ?? ''",
    );
    if (text === words) return;
  }
  throw new Error(`Tab does not reach ${words}`);
}

/** The style of the outline around the page area: `none` where no ring is drawn. */
const ringOfArea = (page: Page) =>
  page.evaluate<string>(
    "getComputedStyle(document.getElementById('page')).outlineStyle",
  );

describe("addresses", () => {
  it("Back returns to the place the page was scrolled to, and a link opens at the top", async () => {
    const task = taskId(served(), "waiting");
    await on(`/${factory("storefront")}/tasks`, async (page) => {
      await page.setViewportSize({ width: 1280, height: 420 });
      const link = page.locator(`.ofs-long-link[href$="/tasks/${task}"]`);
      await link.waitFor();
      await settled(page);
      const top = () =>
        page.evaluate<number>("document.getElementById('page').scrollTop");
      await page.evaluate("document.getElementById('page').scrollBy(0, 60)");
      const left = await top();
      expect(left).toBe(60);
      await link.click();
      // A link forward: another page, at its top.
      await page.locator(".ofs-question").first().waitFor();
      expect(pathOf(page)).toMatch(new RegExp(`/tasks/${task}$`));
      expect(await top()).toBe(0);
      await page.goBack();
      await link.waitFor();
      await expect.poll(top).toBe(left);
      await pagesOf(page, "storefront")
        .getByRole("link", { name: /^Workers/ })
        .click();
      await expect.poll(() => pathOf(page)).toMatch(/\/workers$/);
      await settled(page);
      expect(await top()).toBe(0);
      await page.goBack();
      await link.waitFor();
      await expect.poll(top).toBe(left);
    });
  });

  it("a page that was led to has the focus in its area, and no ring is drawn around the whole of it", async () => {
    await on("/", async (page) => {
      await title(page).filter({ hasText: "Dashboard" }).waitFor();
      // Nobody has pressed a key or a button: the browser would draw the ring of the keyboard.
      await expect
        .poll(() => page.evaluate("document.activeElement?.id"))
        .toBe("page");
      expect(await ringOfArea(page)).toBe("none");
      // The same on the way to any other page, by the keyboard: the link is gone with the old
      // page only when the page is another factory's, so the focus is put there by hand.
      await pagesOf(page, "storefront")
        .getByRole("link", { name: /^Metrics/ })
        .focus();
      await page.keyboard.press("Enter");
      await title(page).filter({ hasText: "Metrics" }).waitFor();
      await page.evaluate("document.activeElement?.blur()");
      await page.goBack();
      await title(page).filter({ hasText: "Dashboard" }).waitFor();
      await expect
        .poll(() => page.evaluate("document.activeElement?.id"))
        .toBe("page");
      expect(await ringOfArea(page)).toBe("none");
    });
  });

  it("back and forward go through the pages, which are not loaded again", async () => {
    await on(`/${factory("storefront")}/inbox`, async (page) => {
      await page.evaluate("window.__same = true");
      await pagesOf(page, "storefront")
        .getByRole("link", { name: /^Tasks/ })
        .click();
      await title(page).filter({ hasText: "Tasks" }).waitFor();
      await page.goBack();
      await title(page).filter({ hasText: "Inbox" }).waitFor();
      await page.goForward();
      await title(page).filter({ hasText: "Tasks" }).waitFor();
      expect(await page.evaluate("window.__same")).toBe(true);
    });
  });
});

describe("by keyboard alone", () => {
  it("a factory's group is closed and opened, and every page of it is reached and opened", async () => {
    const shop = factory("storefront");
    await on(
      `/${shop}/settings`,
      async (page) => {
        const pages = pagesOf(page, "storefront");
        await pages.locator(".shell-work[data-kind=waiting]").waitFor();
        const head = page.locator(`[aria-controls='pages-${shop}']`);
        await tabTo(page, "storefront");
        for (const open of ["false", "true"]) {
          await page.keyboard.press("Enter");
          expect(await head.getAttribute("aria-expanded")).toBe(open);
        }
        // The pages are those the sidebar lists, whichever they are.
        const listed = await pages
          .getByRole("link")
          .evaluateAll((links) =>
            links.map((link): [string, string] => [
              link.querySelector(".kit-nav-label")?.textContent ?? "",
              link.getAttribute("href") ?? "",
            ]),
          );
        expect(listed.length).toBeGreaterThan(1);
        for (const [label, address] of listed) {
          await tabTo(page, label);
          await page.keyboard.press("Enter");
          await expect.poll(() => pathOf(page)).toBe(address);
          await expect
            .poll(() => pages.locator("[aria-current=page]").innerText())
            .toContain(label);
          await title(page).first().waitFor();
          expect(await title(page).allInnerTexts()).not.toContain("Not found");
        }
      },
      { experimental: true },
    );
  });

  it("the first stop skips to the page, which says with the ring that it has the focus", async () => {
    await on(`/${factory("storefront")}/inbox`, async (page) => {
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      expect(await page.evaluate("document.activeElement?.id")).toBe("page");
      expect(await ringOfArea(page)).toBe("solid");
      expect(pathOf(page)).toBe(`/${factory("storefront")}/inbox`);
      expect(new URL(page.url()).hash).toBe("");
    });
  });
});

describe("what the server says", () => {
  it("an event of the stream refreshes the counts, and a new gate is one toast that leads to its task", async () => {
    const shop = factory("storefront");
    let opened = false;
    const before = async (page: Page) => {
      await page.route("**/api/overview", async (route) => {
        const response = await route.fetch();
        const overview: OverviewResponse = await response.json();
        const [gate] = overview.gates;
        const at = overview.factories.find(({ id }) => id === shop);
        if (opened && gate !== undefined && at !== undefined) {
          at.openGates += 1;
          overview.gates.push({
            ...gate,
            factory: { id: shop, name: "storefront" },
            id: "g-new",
            taskId: "t-new",
            name: "gift-message",
          });
        }
        await route.fulfill({ response, json: overview });
      });
    };
    await on(
      `/${shop}/dashboard`,
      async (page) => {
        const count = pagesOf(page, "storefront").locator(
          ".shell-work[data-kind=waiting]",
        );
        await count.waitFor();
        const was = Number.parseInt(await count.innerText(), 10);
        await page.locator(".shell-version").waitFor();
        const box = await boxOf(page, "main");
        opened = true;
        appendError(served(), taskId(served(), "waiting"), "something new");
        await expect
          .poll(async () => Number.parseInt(await count.innerText(), 10))
          .toBe(was + 1);
        const toast = page.locator(".kit-toast");
        await toast.waitFor();
        expect(await toast.count()).toBe(1);
        expect(await toast.innerText()).toContain("gift-message");
        expect(await boxOf(page, "main")).toEqual(box);
        await toast.getByRole("link", { name: "Open the task" }).click();
        await expect.poll(() => pathOf(page)).toBe(`/${shop}/tasks/t-new`);
      },
      { before },
    );
  });

  it("the choice of the rail is there after the page is loaded again", async () => {
    await on(`/${factory("storefront")}/inbox`, async (page) => {
      await page.getByRole("button", { name: "Collapse the sidebar" }).click();
      await page.reload();
      await framed(page);
      const sidebar = page.locator(".shell-sidebar");
      expect(await sidebar.getAttribute("data-rail")).toBe("true");
      await page.getByRole("button", { name: "Expand the sidebar" }).click();
      await page.reload();
      await framed(page);
      expect(await sidebar.getAttribute("data-rail")).toBe("false");
    });
  });
});
