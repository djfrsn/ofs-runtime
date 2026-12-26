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
import { appendError, taskId, whileRuntimeRuns } from "./fixture.js";
import { boxOf, framed, pathOf, servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on, served, factory } = servedShell();

/** The pages of experimental features: there only while those are switched on. */
const EXPERIMENTAL = new Set(["scorers", "improvement", "benchmarks"]);

/** The pages of a factory in the sidebar's order; one without an address is drawn and not built. */
const PAGES: [label: string, page: string | undefined][] = [
  ["New task", "new-task"],
  ["Tasks", "tasks"],
  ["Blueprint", "blueprint"],
  ["Workers", "workers"],
  ["Automations", "automations"],
  ["Scorers", "scorers"],
  ["Self-improvement", "improvement"],
  ["Benchmarks", "benchmarks"],
  ["Metrics", "metrics"],
  ["Factory definition", "definition"],
  ["Factory settings", "settings"],
];

/** A page that draws its own title has other words there than its name. */
const TITLES = new Map([["New task", "Start a new factory task"]]);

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

  it("the bare address leads to the dashboard of the first factory", async () => {
    await on("/", async (page) => {
      await title(page).filter({ hasText: "Dashboard" }).waitFor();
      const [first] = served().home.factories();
      expect(pathOf(page)).toBe(`/${first?.id}/dashboard`);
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

  it("the old address of a task leads to its new one, in the factory it is of", async () => {
    const task = taskId(served(), "waiting");
    await on(`/#/task/${task}`, async (page) => {
      // The page of a task has its own heading: the task's name, and the way back over it.
      await title(page).waitFor();
      await page.locator("main").getByRole("link", { name: "Tasks" }).waitFor();
      expect(pathOf(page)).toBe(`/${factory("storefront")}/tasks/${task}`);
      expect(new URL(page.url()).hash).toBe("");
    });
  });

  it("an address of any depth is served, and one that names nothing says so in the frame", async () => {
    const shop = factory("storefront");
    for (const address of [
      `/${shop}/no-such-page`,
      // Of a page that has no places of its own, as the Inbox has.
      `/${shop}/blueprint/much/deeper/than/that`,
      "/no-such-factory/inbox",
      "/#/no-such-old-page",
      // The page that proved the libraries, until it was removed.
      "/workbench/proof",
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
  it.each([
    ["off", false],
    ["on", true],
  ])(
    "a factory's group is closed and opened, and every page of it is reached; one that is built is opened: experimental features %s",
    async (_, experimental) => {
      const shop = factory("storefront");
      const listed = PAGES.filter(
        ([, id]) => experimental || !EXPERIMENTAL.has(id ?? ""),
      );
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
          const drawn = await pages.locator(".kit-nav-label").allInnerTexts();
          expect(PAGES.filter(([label]) => drawn.includes(label))).toEqual(
            listed,
          );
          for (const [label, id] of listed) {
            await tabTo(page, label);
            const before = pathOf(page);
            if (id === undefined) {
              // It is no link, says why, and takes the reader nowhere.
              expect(
                await page.evaluate("document.activeElement?.tagName"),
              ).toBe("BUTTON");
              await page
                .locator(".kit-tooltip", { hasText: "Not built yet" })
                .last()
                .waitFor();
              await page.keyboard.press("Enter");
              expect(pathOf(page)).toBe(before);
              continue;
            }
            await page.keyboard.press("Enter");
            await title(page)
              .filter({ hasText: TITLES.get(label) ?? label })
              .waitFor();
            expect(pathOf(page)).toBe(`/${shop}/${id}`);
            expect(
              await pages.locator("[aria-current=page]").innerText(),
            ).toContain(label);
          }
        },
        { experimental },
      );
    },
  );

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

  it("the search is drawn and not built: it is reached, says so, and opens nothing", async () => {
    await on(`/${factory("storefront")}/inbox`, async (page) => {
      await tabTo(page, "Search");
      await page
        .locator(".kit-tooltip", { hasText: "Not built yet" })
        .last()
        .waitFor();
      await page.keyboard.press("Enter");
      await page.keyboard.press("/");
      expect(await page.getByRole("dialog").count()).toBe(0);
      expect(pathOf(page)).toBe(`/${factory("storefront")}/inbox`);
    });
  });

  it("a page of another factory is opened from its group", async () => {
    await on(`/${factory("storefront")}/metrics`, async (page) => {
      const pages = pagesOf(page, "docs-site");
      // The factories are drawn once the server has answered. Tab that has passed the sidebar by
      // then comes to them only after a round of the window, which is more stops than `tabTo` takes.
      await page.locator(".shell-head", { hasText: "docs-site" }).waitFor();
      // Its group is closed until its head is pressed, which closes the one that was open.
      expect(await pages.count()).toBe(0);
      await tabTo(page, "docs-site");
      await page.keyboard.press("Enter");
      expect(await pagesOf(page, "storefront").count()).toBe(0);
      await pages.getByRole("link", { name: /^Metrics/ }).focus();
      await page.keyboard.press("Enter");
      await expect
        .poll(() => pathOf(page))
        .toBe(`/${factory("docs-site")}/metrics`);
      expect(await page.locator(".shell-where").innerText()).toMatch(
        /docs-site\s+Metrics/,
      );
    });
  });
});

describe("what the server says", () => {
  it("the runner is alive or not, and its popover has what starts it", async () => {
    const inbox = `/${factory("storefront")}/inbox`;
    await on(inbox, async (page) => {
      const runner = page.getByRole("button", { name: /^Runner/ });
      await expect.poll(() => runner.innerText()).toMatch(/^Runner offline$/);
      await runner.click();
      const more = page.getByRole("dialog", { name: "Local runner" });
      await more.waitFor();
      // The button is there and is not pressed here: it would start a runner (runner-act.test.ts).
      await more.getByRole("button", { name: "Start runner" }).waitFor();
      expect(await more.innerText()).toContain("Offline");
    });
    await whileRuntimeRuns(served(), () =>
      on(inbox, async (page) => {
        const runner = page.getByRole("button", { name: /^Runner/ });
        await expect.poll(() => runner.innerText()).toMatch(/^Runner online$/);
        // Live, the page says nothing of its stream.
        expect(await page.locator(".shell-live").innerText()).toBe("");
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
