/**
 * The Tasks page in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=tasks/<id>`), in light and in dark, where axe finds nothing; the
 * design's sizes; and a list of five thousand, of which only what is seen is in the document. Over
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
import { colour, inEachScheme, settled, style } from "./support.js";
import { type Box, boxesOf, endOf, rightOf } from "./tasks-support.js";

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

/** The names of the rows that are drawn, without what is said of each for a reader that hears. */
const names = (page: Page) =>
  page.evaluate<string[]>(
    "[...document.querySelectorAll('.ofs-long-text .ofs-title-text')].map((e) => e.firstChild.textContent)",
  );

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

  it("the stages are chosen from a menu, and axe finds nothing", async () => {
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
        await expect
          .poll(() => names(page))
          .toEqual(["search-index", "order-export", "coupon-codes"]);
        expect(new URL(page.url()).search).toContain("state=tasks");
      },
      { colorScheme: scheme },
    );
  });
});

async function firstOf(found: Promise<Box[]>): Promise<Box> {
  const [box] = await found;
  if (box === undefined) throw new Error("it is not drawn");
  return box;
}

const middle = ({ x, width }: Box) => Math.round(x + width / 2);

/** The state in a window 1332 by 1011, and the boxes a selector names there. */
const at1332 = (
  state: string,
  body: (find: (selector: string) => Promise<Box[]>) => Promise<void>,
) =>
  on(`/workbench/shell?state=tasks/${state}`, async (page) => {
    await page.setViewportSize({ width: 1332, height: 1011 });
    await page.getByRole("tablist", { name: "Tasks by state" }).waitFor();
    await settled(page);
    await page.screenshot({
      path: join(SHOTS, `next-tasks-${state}-1332.png`),
    });
    await body((selector) => boxesOf(page, selector));
  });

it("AC3: a long trigger beside a wait and its time stay on the one line of the row", async () => {
  await at1332("long-facts", async (find) => {
    const [row, facts, ages] = await Promise.all([
      firstOf(find('.ofs-long-link[href$="/t-heal"]')),
      find('.ofs-long-link[href$="/t-heal"] > .ofs-long-facts > *'),
      find(".ofs-long-age"),
    ]);
    expect(row.height).toBe(58);
    expect(facts).toHaveLength(6);
    const middles = facts.map(({ y, height }) => Math.round(y + height / 2));
    expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(3);
    for (const [at, { x }] of facts.entries()) {
      const before = facts[at - 1];
      if (before !== undefined) expect(x).toBeGreaterThan(rightOf(before));
    }
    expect(new Set(ages.map((age) => Math.round(rightOf(age)))).size).toBe(1);
    // When it goes on is not cut.
    const [time, pill] = await Promise.all([
      firstOf(find(".ofs-long-when")),
      firstOf(find('[href$="/t-heal"] .ofs-long-plain')),
    ]);
    expect(rightOf(time)).toBeLessThan(rightOf(pill));
  });
});

describe("the design's sizes, in a window 1332 by 1011", () => {
  it("the tabs are 28 high and 2 apart, and the first begins 2 before the title", async () => {
    await at1332("one-of-each", async (find) => {
      const title = await firstOf(find("main h1"));
      const tabs = await find(".ofs-state-tab");
      expect(tabs).toHaveLength(13);
      expect(new Set(tabs.map(({ height }) => height))).toEqual(new Set([28]));
      const [first, second] = tabs;
      if (!first || !second) throw new Error("there are thirteen tabs");
      expect(first.x).toBe(title.x - 2);
      expect(second.x - rightOf(first)).toBe(2);
      // The row of them is wider than the page: its last two tabs stand on a second line, which begins under the first.
      const below = tabs.filter(({ y }) => y !== first.y);
      expect(below.map(({ y }) => y)).toEqual([first.y + 30, first.y + 30]);
      expect(below[0]?.x).toBe(first.x);
    });
  });

  it("the bar is 32 high, 12 under the tabs, with a search 300 wide and the order and the view at its end", async () => {
    await at1332("one-of-each", async (find) => {
      const [title, tabs, bar, search] = await Promise.all([
        firstOf(find("main h1")),
        firstOf(find(".ofs-state-tabs")),
        firstOf(find(".ofs-list-bar")),
        firstOf(find(".ofs-search")),
      ]);
      expect(bar.y - endOf(tabs)).toBe(12);
      expect(bar.height).toBe(32);
      expect([bar.x, bar.width]).toEqual([title.x, 995]);
      expect([search.x, search.width, search.height]).toEqual([
        title.x,
        300,
        32,
      ]);
      const filters = await find(".ofs-filter-button");
      expect(filters.map(({ height }) => height)).toEqual([32, 32, 32, 32]);
      const view = await firstOf(find(".ofs-segments"));
      expect(rightOf(view)).toBe(rightOf(bar));
      expect(view.height).toBe(32);
      // Each way to look at the list is as high as the fill, for a hand; what is drawn of it is 26.
      expect((await find(".ofs-segment")).map(({ height }) => height)).toEqual([
        32, 32,
      ]);
    });
  });

  it("the rows begin 14 under the bar and reach 12 past the page at each side; each is 48 high, or 58 with a ticket, with a line of 1 under it", async () => {
    await at1332("one-of-each", async (find) => {
      const [bar, rows] = await Promise.all([
        firstOf(find(".ofs-list-bar")),
        find(".ofs-long-link"),
      ]);
      expect(rows).toHaveLength(11);
      const [queued, waiting, running] = rows;
      if (!queued || !waiting || !running) throw new Error("there are rows");
      expect(queued.y - endOf(bar)).toBe(14);
      for (const { x, width } of rows)
        expect([x - bar.x, width]).toEqual([-12, 1019]);
      // A task that gets a stage moves no row; a ticket, which the second has, takes a line more.
      expect(rows.slice(0, 3).map((row) => row.height)).toEqual([48, 58, 48]);
      expect(waiting.y - endOf(queued)).toBe(1);
      expect(running.y - endOf(waiting)).toBe(1);
      // What a row says at its end stands in columns: the cost, and how long ago.
      const ends = (await find(".ofs-long-age")).map((box) =>
        Math.round(rightOf(box)),
      );
      // After them, up to the end of the bar, is the room of the pull requests: in every row.
      expect(new Set(ends)).toEqual(new Set([Math.round(rightOf(bar)) - 166]));
    });
  });

  it("the buttons beside the title are 36 high and end where the page ends", async () => {
    await at1332("one-of-each", async (find) => {
      const [bar, buttons] = await Promise.all([
        firstOf(find(".ofs-list-bar")),
        find(".ofs-page-actions > .kit-button"),
      ]);
      expect(buttons.map(({ height }) => height)).toEqual([36, 36]);
      expect(Math.round(rightOf(buttons[1] ?? bar))).toBe(
        Math.round(rightOf(bar)),
      );
    });
  });

  it("a column is 256 wide with cards of 236, and a strip 40 by 240 stands 10 beside it", async () => {
    await at1332("board", async (find) => {
      const [title, about, columns, cards, strips] = await Promise.all([
        firstOf(find("main h1")),
        firstOf(find(".ofs-board-about")),
        find(".ofs-board-column"),
        find(".ofs-board-card"),
        find(".ofs-board-strip"),
      ]);
      expect(columns).toHaveLength(6);
      expect(strips.map(({ width, height }) => [width, height])).toEqual([
        [40, 240],
        [40, 240],
        [40, 240],
      ]);
      const [first, second, , implement] = columns;
      const [strip] = strips;
      if (!first || !second || !implement || !strip)
        throw new Error("they are drawn");
      expect([first.x, first.y - endOf(about)]).toEqual([title.x, 12]);
      expect(new Set(columns.map(({ width }) => width))).toEqual(
        new Set([256]),
      );
      expect(second.x - rightOf(first)).toBe(10);
      expect(strip.x - rightOf(implement)).toBe(10);
      expect(new Set(cards.map(({ width }) => width))).toEqual(new Set([236]));
      expect((cards[0]?.x ?? 0) - first.x).toBe(10);
      const control = await firstOf(find(".ofs-filter-switch"));
      const track = await firstOf(find(".ofs-filter-switch .kit-switch"));
      expect(control.height).toBe(32);
      expect([track.width, track.height]).toEqual([26, 16]);
    });
  });

  it("a factory with no task has its picture 320 wide in the middle, 80 under the tabs", async () => {
    await at1332("no-task", async (find) => {
      const [tabs, picture, title, actions] = await Promise.all([
        firstOf(find(".ofs-state-tabs")),
        firstOf(find(".ofs-first-picture")),
        firstOf(find(".ofs-first-title")),
        find(".ofs-first-actions > .kit-button"),
      ]);
      // 320 and its edge at each side.
      expect(picture.width).toBe(322);
      expect(picture.y - endOf(tabs)).toBe(80);
      expect(title.y - endOf(picture)).toBe(32);
      expect(actions.map(({ height }) => height)).toEqual([36, 36]);
      expect(middle(title)).toBe(middle(picture));
    });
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
      if (next !== undefined) expect(next.y - endOf(row)).toBeCloseTo(0, 0);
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
      expect(over.x).toBe(name.x);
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

  it("in one width and at one place over its row, whatever it says, and filled only where it waits on the reader", async () => {
    await on("/workbench/shell?state=tasks/every-moment", async (page) => {
      await page.setViewportSize({ width: 1280, height: 1800 });
      await expect.poll(() => page.locator(".ofs-long-link").count()).toBe(24);
      const rows = await page.locator(".ofs-long-link").all();
      const plain = await colour(page, "surface-card");
      const places = new Set<string>();
      const filled: string[] = [];
      for (const row of rows) {
        const id = await row.getAttribute("id");
        await row.locator(".ofs-long-text").hover({ position: { x: 9, y: 9 } });
        await page
          .locator(`.ofs-long-link[id="${id}"][aria-describedby]`)
          .waitFor();
        await settled(page);
        const [card] = await boxesOf(page, `${TIP} .ofs-now-card`);
        const [name] = await boxesOf(page, `[id="${id}"] .ofs-long-text`);
        if (!card || !name) throw new Error("it is drawn");
        places.add(`${card.width} wide, ${card.x - name.x} in`);
        const ground = await style(
          page.locator(`${TIP} .ofs-now-card`),
          "background-color",
        );
        if (ground !== plain)
          filled.push(await page.locator(`${TIP} b`).innerText());
      }
      expect([...places]).toEqual(["320 wide, 0 in"]);
      expect(filled).toEqual(["Waiting on you", "Waiting on you"]);
      for (const id of ["agent", "question"]) {
        const text = page.locator(`[href$="/t-${id}"] .ofs-long-text`);
        await inEachScheme(page, async (scheme) => {
          await page.mouse.move(2, 2);
          await text.hover({ position: { x: 9, y: 9 } });
          await page.locator(TIP).waitFor();
          await settled(page);
          await page.screenshot({
            path: join(SHOTS, `next-tasks-card-${id}-${scheme}.png`),
          });
        });
      }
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
      expect(await rows.first().getAttribute("aria-setsize")).toBe("5000");
      const height = await page.evaluate<number>(
        "document.querySelector('.ofs-long').getBoundingClientRect().height",
      );
      // 5,000 rows of 48, with a line of 1 under each.
      expect(height).toBe(5000 * 49);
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

  it("is searched as it is typed", async () => {
    await on("/workbench/shell?state=tasks/five-thousand", async (page) => {
      await page
        .getByRole("searchbox", { name: "Search tasks" })
        .fill("task-4999");
      await expect.poll(() => names(page)).toEqual(["task-4999"]);
    });
  });
});
