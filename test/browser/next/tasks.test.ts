/**
 * The Tasks page in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=tasks/<id>`), in light and in dark, where axe finds nothing; what a row
 * says when it is pointed at; and a list of five thousand, of which only what is seen is in the document. Over
 * the fixture home: `tasks-live.test.ts`. Every test ends by checking that the policy was not violated and that every request was
 * a GET (`shell-support.ts`). Each state is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";
import { boxesOf, endOf } from "./tasks-support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

/** The fullest, the longest and the empty states, and those drawn in a way of their own. The page's own tests open the others. */
const STATES: [state: string, words: RegExp][] = [
  ["one-of-each", /checkout-limits/],
  ["no-task", /No tasks on this machine yet/],
  ["failed", /Failed at Security check/],
  ["none-in-tab", /No task has failed\./],
  ["five-thousand", /task-5000/],
  ["long-names", /sent back 2,000×/],
  ["complete", /By the factory\s*2/],
  ["guarantees", /Guarantee broke/],
  ["by-hand", /Finished by hand ·\s*4f1c2d9/],
  ["board", /Waiting for a runner slot/],
  ["board-none", /Empty stages fold to a strip\./],
  ["board-crowded", /task-240/],
  ["board-long-names", /sent back 2,000×/],
  ["every-moment", /Weekly sales by mail/],
  ["loading", /Loading the tasks/],
  ["unavailable", /The control room's server does not answer/],
];

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

describe("every state of the Tasks page", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (state, words) => {
      await on(`/workbench/shell?state=tasks/${state}`, (page) =>
        inEachScheme(page, async (colorScheme) => {
          await page.setViewportSize({ width: 1280, height: 1100 });
          await expect
            .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
            .toMatch(words);
          // A state that is loading keeps its read open, by design.
          await settled(page, { reading: state.endsWith("loading") });
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(SHOTS, `next-tasks-${state}-${colorScheme}.png`),
          });
          expect(await axeFinds(page)).toEqual([]);
          // The window, the page area and the list are no wider than they are seen.
          const wider = await page.evaluate<number[]>(
            "[document.documentElement, ...document.querySelectorAll('main, .ofs-long')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
        }),
      );
    },
  );
});

describe.each(["light", "dark"] as const)("opened in place (%s)", (scheme) => {
  it("New task opens a popover with the command, and axe finds nothing", async () => {
    await on(
      "/workbench/shell?state=tasks/one-of-each",
      async (page) => {
        await page
          .locator("main")
          .getByRole("button", { name: "New task" })
          .click();
        const popover = page.getByRole("dialog", { name: "New task" });
        await popover.waitFor();
        await expect
          .poll(() =>
            page.evaluate<string>(
              "getComputedStyle(document.querySelector('.kit-popover')).opacity",
            ),
          )
          .toBe("1");
        expect(await popover.innerText()).toMatch(
          /ofs run "what to do" --factory storefront/,
        );
        await page.screenshot({
          path: join(SHOTS, `next-tasks-popover-new-${scheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
      },
      { colorScheme: scheme },
    );
  });

  it("the menu of the stages opens, axe finds nothing in it, and a stage can be pressed", async () => {
    await on(
      "/workbench/shell?state=tasks/one-of-each",
      async (page) => {
        await page.getByRole("button", { name: /^Stage/ }).click();
        await page.getByRole("menu", { name: "Stage" }).waitFor();
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-tasks-menu-stage-${scheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
        await page.getByRole("menuitemradio", { name: "implement" }).click();
      },
      { colorScheme: scheme },
    );
  });
});

it.each(["one-of-each", "no-match", "chosen", "no-task", "board-finished"])(
  "in the state %s every link and button has the hand for a pointer, in what New task shows too",
  async (state) => {
    await on(`/workbench/shell?state=tasks/${state}`, async (page) => {
      await page.getByRole("tablist", { name: "Tasks by state" }).waitFor();
      const start = page
        .locator("main")
        .getByRole("button", { name: /^(New|Start a) task$/ });
      if ((await start.count()) > 0) {
        await start.click();
        await page.getByRole("dialog", { name: "New task" }).waitFor();
      }
      const pressed =
        "main a[href], main button:not([aria-disabled=true], :disabled), [role=dialog] button";
      const cursors = () =>
        page.evaluate<string[]>(
          `[...document.querySelectorAll('${pressed}')].filter((e) => getComputedStyle(e).cursor !== 'pointer').map((e) => e.textContent.trim().slice(0, 40))`,
        );
      expect(await cursors()).toEqual([]);
    });
  },
);

it("under 900 wide what stands beside a task's name goes under it, and nothing is cut", async () => {
  await on("/workbench/shell?state=tasks/one-of-each", async (page) => {
    await page.setViewportSize({ width: 640, height: 900 });
    await page.locator(".ofs-long-link").first().waitFor();
    await settled(page);
    await page.screenshot({
      path: join(SHOTS, "next-tasks-one-of-each-640.png"),
    });
    const wider = await page.evaluate<number>(
      "document.querySelector('main').scrollWidth - document.querySelector('main').clientWidth",
    );
    expect(wider).toBe(0);
    // No row lies over the next one, whatever its height.
    const rows = await boxesOf(page, ".ofs-long-one");
    for (const [at, row] of rows.entries()) {
      const next = rows[at + 1];
      if (next !== undefined) expect(next.y - endOf(row)).toBeGreaterThan(-0.5);
    }
  });
});

describe("a row says more of its task when it is pointed at", () => {
  const TIP = "[role=tooltip]";
  const LINK = '.ofs-long-link[href$="/t-run"]';
  const NAME = `${LINK} .ofs-long-text`;

  it("over the row and not on it, one at a time, and the pointer goes through it to the row behind", async () => {
    await on("/workbench/shell?state=tasks/one-of-each", async (page) => {
      const tip = page.locator(TIP);
      await page.locator(NAME).hover({ position: { x: 20, y: 10 } });
      await tip.waitFor();
      expect(await tip.innerText()).toMatch(/Running\s+9m\s+Implement/);
      const [over] = await boxesOf(page, TIP);
      const [row] = await boxesOf(page, LINK);
      const [name] = await boxesOf(page, NAME);
      if (!over || !row || !name) throw new Error("it is drawn");
      expect(endOf(over)).toBeLessThanOrEqual(row.y);
      const id = await tip.getAttribute("id");
      expect(await page.locator(LINK).getAttribute("aria-describedby")).toBe(
        id,
      );
      // The row it lies over is reached through it, and says its own words in its place.
      await page.mouse.move(over.x + 20, row.y - 20);
      await expect.poll(() => tip.innerText()).toMatch(/Waiting on you/);
      expect(await tip.count()).toBe(1);
      expect(await page.locator("[aria-describedby][data-mark]").count()).toBe(
        1,
      );
      await page.mouse.move(2, 2);
      await expect.poll(() => tip.count()).toBe(0);
    });
  });

  it("also at the focus of the keyboard, until Escape; a click goes to the task", async () => {
    await on("/workbench/shell?state=tasks/one-of-each", async (page) => {
      await page.getByRole("button", { name: /^Sort/ }).focus();
      const focused = page.locator(".ofs-long-link:focus");
      while ((await focused.count()) === 0) await page.keyboard.press("Tab");
      // The tip of the control before it may still be closing.
      await expect
        .poll(() => page.locator(TIP).allInnerTexts())
        .toEqual([expect.stringContaining("Queued")]);
      await page.keyboard.press("Escape");
      await expect.poll(() => page.locator(TIP).count()).toBe(0);
      expect(await focused.count()).toBe(1);
      await page.locator(NAME).hover({ position: { x: 20, y: 10 } });
      await page.locator(TIP).waitFor();
      await page.locator(NAME).click({ position: { x: 20, y: 10 } });
      await page.locator(LINK).waitFor({ state: "detached" });
      await expect.poll(() => page.locator(TIP).count()).toBe(0);
    });
  });
});

describe("a list of five thousand tasks", () => {
  it("has only the rows near what is seen in the document, at the top and at the end", async () => {
    await on("/workbench/shell?state=tasks/five-thousand", async (page) => {
      const rows = page.locator(".ofs-long-one");
      await rows.first().waitFor();
      expect(await rows.count()).toBeLessThan(60);
      // Whatever scrolls the page, to its end.
      await page.evaluate(
        "(() => { let e = document.querySelector('.ofs-long'); while (e && !/auto|scroll/.test(getComputedStyle(e).overflowY)) e = e.parentElement; (e ?? document.scrollingElement).scrollTop = 1e9; })()",
      );
      await page.getByRole("link", { name: /^task-1 ?,/ }).waitFor();
      expect(await rows.count()).toBeLessThan(60);
      // The last row ends where the list ends.
      const [list] = await boxesOf(page, ".ofs-long");
      const last = (await boxesOf(page, ".ofs-long-one")).at(-1);
      if (!list || !last) throw new Error("the list is drawn");
      expect(Math.round(endOf(last))).toBe(Math.round(endOf(list)));
    });
  });
});
