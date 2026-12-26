/**
 * The board of the Tasks page in a real browser. Over the fixture home: the choice of it, which this
 * browser remembers for every factory, the address that asks for a view, and a card that is
 * followed. Over the made-up server: how it scrolls, and what a card says when it is pointed at.
 * Every test ends by checking that the policy was not violated and that every request was a GET
 * (`shell-support.ts`). Its states and its sizes: `tasks.test.ts`.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { pathOf, servedShell } from "./shell-support.js";
import { settled } from "./support.js";
import { boxesOf, endOf, rightOf } from "./tasks-support.js";

const { on, factory } = servedShell();

const BOARD = ".ofs-board";
const CARDS = ".ofs-board-card";
const ROWS = ".ofs-long-link";

const view = (page: Page, name: "List" | "Board") =>
  page.getByRole("button", { name, exact: true });

/** The address the browser is at, after its host. */
const addressOf = (page: Page) => {
  const { pathname, search } = new URL(page.url());
  return pathname + search;
};

describe("the board over the fixture home", () => {
  it("is remembered: it holds after a reload and on another factory, with its finished tasks", async () => {
    await on(`/${factory("storefront")}/tasks`, async (page) => {
      await page.locator(ROWS).first().waitFor();
      await view(page, "Board").click();
      await page.locator(BOARD).waitFor();
      expect(addressOf(page)).toBe(`/${factory("storefront")}/tasks`);
      await page.getByRole("switch", { name: "Show finished tasks" }).click();
      await page.reload();
      await page.locator(BOARD).waitFor();
      expect(
        await page
          .getByRole("switch", { name: "Show finished tasks" })
          .isChecked(),
      ).toBe(true);
      const { origin } = new URL(page.url());
      await page.goto(`${origin}/${factory("docs-site")}/tasks`);
      await expect
        .poll(() => view(page, "Board").getAttribute("aria-pressed"))
        .toBe("true");
      await view(page, "List").click();
      await page.reload();
      await page.locator(ROWS).first().waitFor();
      expect(await page.locator(BOARD).count()).toBe(0);
    });
  });

  it("an address says how the tasks are shown at that visit, and changes nothing that is remembered", async () => {
    await on(`/${factory("storefront")}/tasks?view=board`, async (page) => {
      await page.locator(BOARD).waitFor();
      const { origin } = new URL(page.url());
      const plain = `${origin}/${factory("storefront")}/tasks`;
      await page.goto(plain);
      await page.locator(ROWS).first().waitFor();
      await view(page, "Board").click();
      await page.locator(BOARD).waitFor();
      await page.goto(`${plain}?view=list`);
      await page.locator(ROWS).first().waitFor();
      expect(await page.locator(BOARD).count()).toBe(0);
      await page.goto(plain);
      await page.locator(BOARD).waitFor();
    });
  });

  it("asks for the tasks, the blueprint, the plans and the queue, once each, and a card reached by keyboard opens its task", async () => {
    const asked: string[] = [];
    await on(
      `/${factory("storefront")}/tasks?view=board`,
      async (page) => {
        await page.locator(CARDS).first().waitFor();
        await settled(page);
        expect(asked.toSorted()).toEqual([
          `/api/factory/${factory("storefront")}`,
          `/api/factory/${factory("storefront")}/plans`,
          `/api/factory/${factory("storefront")}/queue`,
          `/api/tasks?factory=${factory("storefront")}`,
        ]);
        await view(page, "Board").focus();
        await page.keyboard.press("Tab");
        expect(
          await page.evaluate<string | null>(
            "document.activeElement.getAttribute('aria-label')",
          ),
        ).toBe("Tasks by stage");
        await page.keyboard.press("Tab");
        const card = page.locator(`${CARDS}:focus`);
        const to = await card.getAttribute("href");
        expect(to).toMatch(/^\/[^/]+\/tasks\/t-[^/]+$/);
        await page.keyboard.press("Enter");
        await expect.poll(() => pathOf(page)).toBe(to);
        await page.goBack();
        await page.locator(BOARD).waitFor();
        const last = page.locator(CARDS).last();
        const there = await last.getAttribute("href");
        await last.click();
        await expect.poll(() => pathOf(page)).toBe(there);
      },
      {
        before: async (page) => {
          page.on("request", (request) => {
            const { pathname, search } = new URL(request.url());
            if (/^\/api\/(tasks$|factory\/)/.test(pathname))
              asked.push(pathname + search);
          });
        },
      },
    );
  });
});

it.each([1440, 390])(
  "in a window %i wide the board scrolls sideways and the page does not, and its last column is reached",
  async (width) => {
    await on("/workbench/shell?state=tasks/board-finished", async (page) => {
      await page.setViewportSize({ width, height: 900 });
      const board = page.getByRole("region", { name: "Tasks by stage" });
      await board.waitFor();
      await settled(page);
      const scrolls = () =>
        page.evaluate<number[]>(
          "['html', 'main', '.ofs-board'].map((s) => { const e = document.querySelector(s); return e.scrollWidth - e.clientWidth; })",
        );
      const [window, main, sideways] = await scrolls();
      expect([window, main]).toEqual([0, 0]);
      expect(sideways).toBeGreaterThan(400);
      await board.focus();
      await page.evaluate(
        "document.querySelector('.ofs-board').scrollLeft = 1e6",
      );
      const [area] = await boxesOf(page, ".ofs-board");
      const last = (await boxesOf(page, ".ofs-board-column")).at(-1);
      if (!area || !last) throw new Error("they are drawn");
      expect(rightOf(last)).toBeLessThanOrEqual(rightOf(area));
      expect(last.x).toBeGreaterThanOrEqual(area.x);
      // No card lies over the next one.
      const cards = await boxesOf(
        page,
        ".ofs-board-column:last-child .ofs-board-card",
      );
      expect(cards).toHaveLength(20);
      for (const [at, card] of cards.entries()) {
        const next = cards[at + 1];
        if (next !== undefined) expect(next.y - endOf(card)).toBeCloseTo(8, 0);
      }
    });
  },
);

it("a card says more of its task when it is pointed at, over itself", async () => {
  await on("/workbench/shell?state=tasks/board", async (page) => {
    const tip = page.locator("[role=tooltip]");
    await page.locator('.ofs-board-card[href$="/t-run"]').hover();
    await tip.waitFor();
    expect(await tip.innerText()).toMatch(/Running\s+9m\s+Implement/);
  });
});
