/**
 * What moves and what does not in the control room's frame, in a real browser: a row answers the
 * pointer at once, the rail's marks and tooltips, and the page area stays where it is, whatever
 * arrives around it. That the frame's transitions take the motion tokens, and none runs under
 * reduced motion, is `app/src/styles/motion-rules.test.ts`'s and `workbench.test.ts`'s.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { boxOf, servedShell } from "./shell-support.js";
import { colour, settled, style } from "./support.js";

const { on, factory } = servedShell();

/**
 * The made-up frame has no answer for what the page inside it asks, and the page asks a second
 * time a second later: here the frame is what is read, and that read is not waited for.
 */
const FRAME_ALONE = { reading: true } as const;

const SEEDED = "/workbench/shell?state=live";

/** The frame has everything the server says, and nothing moves. */
async function arrived(page: Page): Promise<void> {
  await page.locator(".shell-tile-dot").first().waitFor();
  await settled(page, FRAME_ALONE);
}

describe("the sidebar", () => {
  it("as a rail has a tooltip on every row that the keyboard reaches, and no words beside the icons", async () => {
    await on("/workbench/shell?state=rail", async (page) => {
      await arrived(page);
      const rows = page.locator(".shell-sidebar .kit-nav-row");
      const words = await rows.allTextContents();
      expect(words.length).toBeGreaterThan(1);
      expect(
        await page
          .locator(".shell-sidebar .kit-nav-row .kit-nav-label")
          .count(),
      ).toBe(0);
      // Past the link that skips to the page.
      await page.keyboard.press("Tab");
      for (const row of words) {
        await page.keyboard.press("Tab");
        // The tooltip names the row that has the focus.
        await expect
          .poll(
            async () => {
              const said = await page.locator(".kit-tooltip").allInnerTexts();
              const name = said[0]?.split(/[,(]/)[0]?.trim() ?? "";
              return said.length === 1 && name !== "" && row.startsWith(name);
            },
            { message: row },
          )
          .toBe(true);
      }
    });
  });

  it("as a rail has the number of tasks that wait on the upper right of a factory's icon, in the attention colour, and moves no icon", async () => {
    await on("/workbench/shell?state=rail", async (page) => {
      await arrived(page);
      const marks = page.locator(".kit-nav-mark");
      const waiting = page.getByRole("link", { name: /^storefront/ });
      const mark = await waiting.locator(".kit-nav-mark").boundingBox();
      const icon = await waiting.locator(".shell-tile").boundingBox();
      const plain = await page
        .getByRole("link", { name: /^docs-site/ })
        .locator(".shell-tile")
        .boundingBox();
      if (mark === null || icon === null || plain === null)
        throw new Error("not drawn");
      expect(mark.x + mark.width / 2).toBeGreaterThan(icon.x + icon.width / 2);
      expect(mark.y + mark.height / 2).toBeLessThan(icon.y + icon.height / 2);
      expect(icon.x).toBe(plain.x);
      expect(await style(marks.first(), "background-color")).toBe(
        await colour(page, "status-warn"),
      );
      expect(await style(marks.first(), "color")).toBe(
        await colour(page, "status-warn-on"),
      );
      await page.getByRole("button", { name: "Expand the sidebar" }).click();
      expect(await marks.count()).toBe(0);
    });
  });

  it("a row answers the press in the frame of it", async () => {
    await on(SEEDED, async (page) => {
      await arrived(page);
      const row = page
        .getByRole("navigation", { name: "storefront" })
        .getByRole("link", { name: "Blueprint" });
      await row.hover();
      await settled(page, FRAME_ALONE);
      await page.mouse.down();
      expect(await style(row, "background-color")).toBe(
        await colour(page, "surface-active"),
      );
      await page.mouse.up();
    });
  });
});

describe("the rows of the sidebar", () => {
  it("a click on a page of a second factory moves and resizes nothing: only the fill of the row the reader is at changes", async () => {
    // The count that arrives is of proposals, which an experimental page has.
    await on("/workbench/shell?state=experimental", async (page) => {
      await arrived(page);
      await page.locator(".shell-head", { hasText: "docs-site" }).click();
      const pages = page.getByRole("navigation", { name: "docs-site" });
      await pages.locator(".shell-count").waitFor({ state: "detached" });
      await settled(page, FRAME_ALONE);
      /** Every row and button of the sidebar: where it is, how large, and in what type. */
      const rows = () =>
        page.evaluate<string[]>(
          `[...document.querySelectorAll('.shell-sidebar :is(a, button, .shell-branch, h2, p)')].map((one) => { const { x, y, width, height } = one.getBoundingClientRect(); return [x, y, width, height, getComputedStyle(one).font].join(' '); })`,
        );
      const before = await rows();
      expect(before.length).toBeGreaterThan(0);
      const row = pages.getByRole("link", { name: "Metrics" });
      await row.click();
      await page.locator(".shell-where", { hasText: "docs-site" }).waitFor();
      // The count of its proposals arrives with it, at the end of a row that keeps its box.
      await pages.locator(".shell-count").waitFor();
      await page.mouse.move(800, 500);
      await settled(page, FRAME_ALONE);
      expect(await row.getAttribute("aria-current")).toBe("page");
      expect(await rows()).toEqual(before);
      expect(await style(row, "background-color")).toBe(
        await colour(page, "surface-active"),
      );
    });
  });

  it("the pointer says what can be pressed: a hand on a head, a row, a button and a recent task", async () => {
    await on(SEEDED, async (page) => {
      await arrived(page);
      const cursor = (part: string) =>
        style(page.locator(part).first(), "cursor");
      expect({
        head: await cursor(".shell-head"),
        dashboard: await cursor(".shell-side-top a"),
        page: await cursor(".shell-pages a"),
        collapse: await cursor("[aria-label='Collapse the sidebar']"),
        recent: await cursor(".shell-recent"),
        runner: await cursor(".shell-runner"),
      }).toEqual({
        head: "pointer",
        dashboard: "pointer",
        page: "pointer",
        collapse: "pointer",
        recent: "pointer",
        runner: "pointer",
      });
      await page.getByRole("button", { name: "Collapse the sidebar" }).click();
      expect(await cursor(".shell-rail a")).toBe("pointer");
      expect(await cursor(".shell-sidebar button")).toBe("pointer");
    });
  });
});

/** Keeps every place the page area has in any frame from now on. */
const WATCH = `(() => {
  window.__places = new Set();
  const look = () => {
    const main = document.querySelector('main')?.getBoundingClientRect();
    if (main !== undefined) window.__places.add(JSON.stringify(main));
    requestAnimationFrame(look);
  };
  look();
})()`;

const places = (page: Page) => page.evaluate<number>("window.__places.size");

describe("the page area stays where it is", () => {
  it("when the counts, the runner and the stream arrive after the first draw, and the frame's own reads come after the overview", async () => {
    const asked: string[] = [];
    let answer: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await on(
      `/${factory("storefront")}/inbox`,
      async (page) => {
        await page.locator(".shell-runner").waitFor();
        // The overview is held until the frame was measured.
        await settled(page, { reading: true });
        expect(await page.locator(".shell-head").count()).toBe(0);
        // The frame is drawn, and nothing but the overview has been asked for it.
        expect(asked).toEqual([]);
        const before = await boxOf(page, "main");
        answer?.();
        await page.locator(".shell-version").waitFor();
        expect(asked).toContain("/api/frame");
        expect(asked).toContain("/api/frame/factories");
        await page
          .locator(".shell-pages .shell-work[data-kind=waiting]")
          .waitFor();
        await page.locator(".shell-tile-dot").first().waitFor();
        expect(await boxOf(page, "main")).toEqual(before);
        expect(await places(page)).toBe(1);
      },
      {
        before: async (page) => {
          await page.addInitScript(WATCH);
          page.on("request", (request) => {
            const { pathname } = new URL(request.url());
            if (pathname.startsWith("/api/frame")) asked.push(pathname);
          });
          await page.route("**/api/overview", async (route) => {
            await held;
            await route.continue();
          });
        },
      },
    );
  });

  it("when a gate opens and when the stream breaks and returns, which the top bar says beside a runner that stays", async () => {
    await on(SEEDED, async (page) => {
      await arrived(page);
      await page.evaluate(WATCH);
      const runner = await boxOf(page, ".shell-runner");
      const version = await boxOf(page, ".shell-version");
      const says = (words: RegExp) =>
        expect
          .poll(() => page.locator(".shell-live").innerText())
          .toMatch(words);
      await says(/^$/);
      await page.getByRole("button", { name: "Three gates open" }).click();
      await page.locator(".kit-toast").waitFor();
      await page.getByRole("button", { name: "The stream breaks" }).click();
      await says(/./);
      expect(await boxOf(page, ".shell-runner")).toEqual(runner);
      expect(await boxOf(page, ".shell-version")).toEqual(version);
      await page.getByRole("button", { name: "The stream returns" }).click();
      await says(/^$/);
      expect(await boxOf(page, ".shell-runner")).toEqual(runner);
      expect(await places(page)).toBe(1);
    });
  });
});
