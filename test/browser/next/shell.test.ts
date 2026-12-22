/**
 * The control room's frame over a real server and the fixture home: its addresses and the old ones,
 * the navigation by keyboard alone, the runner and the live stream, and what an event of the stream
 * changes. Every test ends by checking that the policy was not violated and that no request of the
 * page was anything but a GET (`shell-support.ts`). Its states are in `shell-states.test.ts`, how it
 * moves is in `shell-motion.test.ts`.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { OverviewResponse } from "../../../src/ui/server/api-types.js";
import { appendError, taskId, whileRuntimeRuns } from "../app/support-tasks.js";
import { boxOf, framed, pathOf, servedShell } from "./shell-support.js";

const { on, served, factory } = servedShell();

const PAGES = [
  "Dashboard",
  "Inbox",
  "Tasks",
  "Blueprint",
  "Metrics",
  "Benchmarks",
  "Improvement",
  "Settings",
];

const title = (page: Page) => page.getByRole("heading", { level: 1 });

/** Tab until the element that has the focus holds the words, at most as often as there are stops. */
async function tabTo(page: Page, words: string): Promise<void> {
  for (let stops = 0; stops < 30; stops += 1) {
    await page.keyboard.press("Tab");
    const text = await page.evaluate<string>(
      "document.activeElement?.querySelector('.kit-nav-label')?.textContent ?? ''",
    );
    if (text === words) return;
  }
  throw new Error(`Tab does not reach ${words}`);
}

describe("addresses", () => {
  it("the bare address leads to the dashboard of the first factory", async () => {
    await on("/", async (page) => {
      await title(page).filter({ hasText: "Dashboard" }).waitFor();
      const [first] = served().home.factories();
      expect(pathOf(page)).toBe(`/${first?.id}/dashboard`);
    });
  });

  it("the old address of a task leads to its new one, in the factory it is of", async () => {
    const task = taskId(served(), "waiting");
    await on(`/#/task/${task}`, async (page) => {
      await title(page)
        .filter({ hasText: `Task ${task}` })
        .waitFor();
      expect(pathOf(page)).toBe(`/${factory("storefront")}/tasks/${task}`);
      expect(new URL(page.url()).hash).toBe("");
    });
  });

  it("an address of any depth is served, and one that names nothing says so in the frame", async () => {
    const shop = factory("storefront");
    for (const address of [
      `/${shop}/no-such-page`,
      `/${shop}/inbox/much/deeper/than/that`,
      "/no-such-factory/inbox",
      "/#/no-such-old-page",
    ])
      await on(address, async (page) => {
        await title(page).filter({ hasText: "Not found" }).waitFor();
        expect(await page.locator(".shell-sidebar").isVisible()).toBe(true);
        await page.getByRole("link", { name: "Open the dashboard" }).click();
        await title(page).filter({ hasText: "Dashboard" }).waitFor();
      });
  });

  it("back and forward go through the pages, which are not loaded again", async () => {
    await on(`/${factory("storefront")}/inbox`, async (page) => {
      await page.evaluate("window.__same = true");
      await page.getByRole("link", { name: "Tasks" }).click();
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
  it("every item of the navigation is reached and opened", async () => {
    await on(`/${factory("storefront")}/settings`, async (page) => {
      await page.locator(".shell-pages .kit-count").first().waitFor();
      expect(await page.locator(".shell-pages a").count()).toBe(PAGES.length);
      for (const label of PAGES) {
        await tabTo(page, label);
        await page.keyboard.press("Enter");
        await title(page).filter({ hasText: label }).waitFor();
        expect(pathOf(page)).toBe(
          `/${factory("storefront")}/${label.toLowerCase()}`,
        );
        expect(
          await page.locator(".shell-pages [aria-current=page]").innerText(),
        ).toContain(label);
      }
    });
  });

  it("the first stop skips to the page", async () => {
    await on(`/${factory("storefront")}/inbox`, async (page) => {
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      expect(await page.evaluate("document.activeElement?.id")).toBe("page");
      expect(pathOf(page)).toBe(`/${factory("storefront")}/inbox`);
      expect(new URL(page.url()).hash).toBe("");
    });
  });

  it("the search opens with /, goes to what is chosen, and gives the focus back", async () => {
    await on(`/${factory("storefront")}/inbox`, async (page) => {
      await page.locator(".shell-pages .kit-count").first().waitFor();
      await tabTo(page, "Search");
      await page.keyboard.press("/");
      const search = page.getByRole("dialog", { name: "Search" });
      await search.locator("input:focus").waitFor();
      await page.keyboard.type("bluepr");
      const chosen = search.getByRole("option", { selected: true });
      await chosen.filter({ hasText: "Blueprint" }).waitFor();
      await page.keyboard.press("Enter");
      await title(page).filter({ hasText: "Blueprint" }).waitFor();
      await search.waitFor({ state: "detached" });
      expect(await page.evaluate("document.activeElement?.innerText")).toMatch(
        /Search/,
      );
    });
  });

  it("the switcher changes the factory and keeps the page", async () => {
    await on(`/${factory("storefront")}/metrics`, async (page) => {
      await page.locator(".shell-pages .kit-count").first().waitFor();
      await tabTo(page, "storefront");
      await page.keyboard.press("Enter");
      const focused = () =>
        page.evaluate<string>(
          "document.activeElement?.closest('[role=menuitemradio]')?.innerText ?? ''",
        );
      await expect.poll(focused).toMatch(/storefront/);
      await page.keyboard.type("docs");
      await expect.poll(focused).toMatch(/docs-site/);
      await page.keyboard.press("Enter");
      await expect
        .poll(() => pathOf(page))
        .toBe(`/${factory("docs-site")}/metrics`);
    });
  });
});

describe("what the server says", () => {
  it("the runner is alive or not, and what starts it is a command to copy", async () => {
    const inbox = `/${factory("storefront")}/inbox`;
    await on(inbox, async (page) => {
      const runner = page.getByRole("button", { name: /^Runner/ });
      await expect.poll(() => runner.innerText()).toMatch(/Runner not alive/);
      await runner.click();
      const more = page.getByRole("dialog", { name: "Runner" });
      await more.waitFor();
      expect(await more.locator("code").innerText()).toBe("ofs start");
    });
    await whileRuntimeRuns(served(), () =>
      on(inbox, async (page) => {
        const runner = page.getByRole("button", { name: /^Runner/ });
        await expect.poll(() => runner.innerText()).toMatch(/Runner alive/);
        await expect
          .poll(() => page.locator(".shell-live").innerText())
          .toMatch(/Live · updated just now/);
      }),
    );
  });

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
        const count = page.locator(".shell-pages .kit-count").first();
        await count.waitFor();
        const was = Number.parseInt(await count.innerText(), 10);
        await expect
          .poll(() => page.locator(".shell-live").innerText())
          .toMatch(/Live/);
        const box = await boxOf(page, "main");
        opened = true;
        appendError(served(), taskId(served(), "waiting"), "something new");
        await expect
          .poll(async () => Number.parseInt(await count.innerText(), 10))
          .toBe(was + 1);
        const toast = page.locator(".kit-toast");
        await toast.waitFor();
        expect(await toast.count()).toBe(1);
        expect(await toast.innerText()).toContain(
          "A gate is open: gift-message",
        );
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
      expect((await boxOf(page, ".shell-sidebar")).width).toBe(56);
      await page.getByRole("button", { name: "Expand the sidebar" }).click();
      await page.reload();
      await framed(page);
      expect((await boxOf(page, ".shell-sidebar")).width).toBe(272);
    });
  });
});
