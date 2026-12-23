/**
 * The Tasks page in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=tasks/<id>`), in light and in dark, where axe finds nothing; the
 * design's sizes; a list of five thousand, of which only what is seen is in the document; and over
 * the fixture home, a row followed by keyboard, and what the live stream changes, which moves
 * nothing. Every test ends by checking that the policy was not violated and that every request was
 * a GET (`shell-support.ts`). Each state is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { TasksResponse } from "../../../src/ui/server/api-types.js";
import { appendError, taskId } from "../app/support-tasks.js";
import { SHOTS } from "../helpers.js";
import { pathOf, servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["one-of-each", /checkout-limits/],
  ["no-task", /No tasks on this machine yet/],
  ["no-task-no-runner", /Runner not running · a task waits/],
  ["failed", /Failed at security-check/],
  ["none-in-tab", /No task has failed\./],
  ["no-match", /No task matches the search and the filters\./],
  ["chosen", /Only the 2 tasks a link chose are listed\./],
  ["runner-stopped", /No runner/],
  ["five-thousand", /task-5000/],
  ["long-names", /sent back 2,000×/],
  ["fields-absent", /Limit the items of one checkout/],
  ["one-task", /The page of a task is not built yet\./],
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
    "[...document.querySelectorAll('.ofs-long-text')].map((e) => e.firstChild.textContent)",
  );

describe("every state of the Tasks page", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(STATES)(
      `%s (${colorScheme}): it says so, axe finds nothing, and no policy is broken`,
      async (state, words) => {
        await on(
          `/workbench/shell?state=tasks/${state}`,
          async (page) => {
            await page.setViewportSize({ width: 1280, height: 1100 });
            await expect
              .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
              .toMatch(words);
            await settled(page);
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
          },
          { colorScheme },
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

type Box = Record<"x" | "y" | "width" | "height", number>;

/** The box of everything in the page that the selector names. */
const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

async function firstOf(found: Promise<Box[]>): Promise<Box> {
  const [box] = await found;
  if (box === undefined) throw new Error("it is not drawn");
  return box;
}

const endOf = ({ y, height }: Box) => y + height;
const rightOf = ({ x, width }: Box) => x + width;

describe("the design's sizes, in a window 1332 by 1011", () => {
  /** The state in that window, and the boxes a selector names there. */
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

  it("the tabs are 28 high and 2 apart, and the first begins 2 before the title", async () => {
    await at1332("one-of-each", async (find) => {
      const title = await firstOf(find("main h1"));
      const tabs = await find(".ofs-state-tab");
      expect(tabs).toHaveLength(12);
      expect(new Set(tabs.map(({ height }) => height))).toEqual(new Set([28]));
      const [first, second] = tabs;
      if (!first || !second) throw new Error("there are twelve tabs");
      expect(first.x).toBe(title.x - 2);
      expect(second.x - rightOf(first)).toBe(2);
      // The row of them is wider than the page, and its last tab stands under the first.
      expect(tabs.at(-1)?.x).toBe(first.x);
      expect(tabs.at(-1)?.y).toBe(first.y + 30);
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
      expect([search.x, Math.round(search.width), search.height]).toEqual([
        title.x,
        300,
        32,
      ]);
      const filters = await find(".ofs-filter-button");
      expect(filters.map(({ height }) => height)).toEqual([32, 32, 32, 32]);
      const view = await firstOf(find(".ofs-segments"));
      expect(rightOf(view)).toBe(rightOf(bar));
      expect(view.height).toBe(32);
      expect((await find(".ofs-segment")).map(({ height }) => height)).toEqual([
        26, 26,
      ]);
    });
  });

  it("the rows begin 14 under the bar and reach 12 past the page at each side; each is 47 high, and they are 2 apart", async () => {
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
      // One with no stage is as high as one with: a task that gets a stage moves no row.
      expect([queued.height, waiting.height]).toEqual([47, 47]);
      expect(waiting.y - endOf(queued)).toBe(2);
      expect(running.y - endOf(waiting)).toBe(2);
      // What a row says at its end stands in columns: the cost, and how long ago.
      const ends = (await find(".ofs-long-age")).map((box) =>
        Math.round(rightOf(box)),
      );
      expect(new Set(ends)).toEqual(new Set([Math.round(rightOf(bar))]));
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
      const middle = ({ x, width }: Box) => Math.round(x + width / 2);
      expect(middle(title)).toBe(middle(picture));
    });
  });
});

it.each(["one-of-each", "no-match", "chosen", "no-task"])(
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
      if (next !== undefined) expect(next.y - endOf(row)).toBeCloseTo(2, 0);
    }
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
      // 5,000 rows of 47, 2 apart.
      expect(height).toBe(5000 * 49 - 2);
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

const ROWS = ".ofs-long-link";

/** Every tab, the bar and its parts, and every row: what must not move when the server tells of something new. */
const boxes = (page: Page) =>
  boxesOf(
    page,
    `main h1, .ofs-page-actions, .ofs-state-tabs, .ofs-state-tab, .ofs-list-bar, .ofs-search, .ofs-filter-button, .ofs-segments, .ofs-long, .ofs-long-one, ${ROWS}`,
  );

/** The page over the fixture home, whose tasks `change` alters once `now` was called. */
async function onChanging(
  change: (tasks: TasksResponse) => void,
  body: (page: Page, now: () => void) => Promise<void>,
): Promise<void> {
  let changed = false;
  let live: Promise<unknown> = Promise.resolve();
  await on(
    `/${factory("storefront")}/tasks`,
    async (page) => {
      await page.locator(ROWS).first().waitFor();
      // The page says nowhere that it is live: the stream has answered.
      await live;
      await settled(page);
      await body(page, () => {
        changed = true;
        appendError(served(), taskId(served(), "waiting"), "something new");
      });
    },
    {
      before: async (page) => {
        live = page.waitForResponse((response) =>
          (response.headers()["content-type"] ?? "").startsWith(
            "text/event-stream",
          ),
        );
        await page.route("**/api/tasks?*", async (route) => {
          const response = await route.fetch();
          const tasks: TasksResponse = await response.json();
          if (changed) change(tasks);
          await route.fulfill({ response, json: tasks });
        });
      },
    },
  );
}

function fail(): never {
  throw new Error("the fixture has no task");
}

/** A task that was started after every other. */
function taskStarts(tasks: TasksResponse): void {
  const [task] = tasks.tasks;
  if (task === undefined) throw new Error("the fixture has no task");
  tasks.tasks.unshift({
    ...task,
    id: "t-new",
    name: "gift-message",
    status: "queued",
    createdAt: "2099-01-01T00:00:00.000Z",
  });
}

/** Where the row leads that has the keyboard's focus; "" when none has it. */
const focusedRow = (page: Page) =>
  page.evaluate<string>(
    `document.activeElement?.closest('${ROWS}') ? document.activeElement.getAttribute('href') : ''`,
  );

/** Tab until a row of the list has the focus, and where that row leads. */
async function tabToRow(page: Page): Promise<string> {
  for (let stops = 0; stops < 60 && (await focusedRow(page)) === ""; stops += 1)
    await page.keyboard.press("Tab");
  const address = await focusedRow(page);
  expect(address).toMatch(/^\/[^/]+\/tasks\/t-[^/]+$/);
  return address;
}

describe("over the fixture home", () => {
  it("asks the server one thing of its own, and a tab or a filter asks nothing more", async () => {
    const asked: string[] = [];
    await on(
      `/${factory("storefront")}/tasks`,
      async (page) => {
        await page.locator(ROWS).first().waitFor();
        await page.getByRole("tab", { name: /^Failed/ }).click();
        await page.getByRole("searchbox", { name: "Search tasks" }).fill("a");
        await page.getByRole("tab", { name: "All tasks" }).click();
        await page.locator(ROWS).first().waitFor();
        expect(new URL(page.url()).search).toBe("?q=a");
        expect(asked).toEqual([`/api/tasks?factory=${factory("storefront")}`]);
      },
      {
        before: async (page) => {
          page.on("request", (request) => {
            const { pathname, search } = new URL(request.url());
            if (pathname === "/api/tasks") asked.push(pathname + search);
          });
        },
      },
    );
  });

  it("the tabs are walked by the arrow keys, and a row is reached and followed by keyboard to its task", async () => {
    await on(`/${factory("storefront")}/tasks`, async (page) => {
      await page.locator(ROWS).first().waitFor();
      await page.getByRole("tab", { name: "All tasks" }).focus();
      await page.keyboard.press("ArrowRight");
      await expect
        .poll(() => new URL(page.url()).search)
        .toBe("?status=waiting_gate");
      await page.keyboard.press("Home");
      await expect.poll(() => new URL(page.url()).search).toBe("");
      const address = await tabToRow(page);
      await page.keyboard.press("Enter");
      await expect.poll(() => pathOf(page)).toBe(address);
      // The way back leads to the list as it was.
      await page.goBack();
      await page.locator(ROWS).first().waitFor();
      expect(pathOf(page)).toBe(`/${factory("storefront")}/tasks`);
    });
  });

  it("what the live stream changes in a row moves no tab, no bar and no row", async () => {
    await onChanging(
      (tasks) => {
        for (const task of tasks.tasks) {
          task.cost = { ...task.cost, usd: 1234.56, notReported: 3 };
          task.rework += 1000;
        }
      },
      async (page, now) => {
        const was = await boxes(page);
        // The title, the tabs, the bar and its parts, the list, and its rows.
        expect(was.length).toBeGreaterThan(8);
        const text = await page.locator("main").innerText();
        now();
        await expect
          .poll(() => page.locator("main").innerText())
          .toMatch(/≥ \$1,234\.56/);
        expect(await page.locator("main").innerText()).not.toBe(text);
        expect(await boxes(page)).toEqual(was);
      },
    );
  });

  it("tasks that change their state move no tab and no row while the pointer is at a tab, and are counted when it leaves", async () => {
    await onChanging(
      (tasks) => {
        for (const task of tasks.tasks) task.status = "queued";
        for (let more = 0; more < 12; more += 1)
          tasks.tasks.push({
            ...(tasks.tasks[0] ?? fail()),
            id: `t-more${more}`,
            createdAt: "2000-01-01T00:00:00.000Z",
          });
      },
      async (page, now) => {
        const queued = page.getByRole("tab", { name: /^Queued/ });
        const said = await queued.innerText();
        await page.getByRole("tab", { name: "All tasks" }).hover();
        const was = await boxes(page);
        now();
        // What a row says of itself is current; where it stands and what the tabs count is held.
        await expect
          .poll(() => page.locator(ROWS).first().innerText())
          .toMatch(/Queued/);
        expect(await queued.innerText()).toBe(said);
        expect(await boxes(page)).toEqual(was);
        await page.mouse.move(0, 0);
        await expect.poll(() => queued.innerText()).toMatch(/\d\d$/);
      },
    );
  });

  it("a task that arrives moves nothing while the pointer is at a row, and is listed when it leaves", async () => {
    await onChanging(taskStarts, async (page, now) => {
      const row = page.locator(ROWS).first();
      const pointed = await row.innerText();
      const was = await boxes(page);
      await row.hover();
      now();
      await page.getByText("1 change is shown when you move away").waitFor();
      expect(await row.innerText()).toBe(pointed);
      expect(await boxes(page)).toEqual(was);
      await page.mouse.move(0, 0);
      await expect.poll(() => row.innerText()).toMatch(/gift-message/);
    });
  });

  it("a task that arrives waits while the keyboard goes from row to row, until it leaves the list", async () => {
    await onChanging(taskStarts, async (page, now) => {
      const rows = page.locator(ROWS);
      const first = await tabToRow(page);
      const were = await rows.allInnerTexts();
      expect(were.length).toBeGreaterThan(1);
      now();
      await page.getByText("1 change is shown when you move away").waitFor();
      await page.keyboard.press("Tab");
      expect(await focusedRow(page)).toMatch(/\/tasks\/t-/);
      expect(await focusedRow(page)).not.toBe(first);
      expect(await rows.allInnerTexts()).toEqual(were);
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Shift+Tab");
      await expect.poll(() => rows.first().innerText()).toMatch(/gift-message/);
    });
  });
});
