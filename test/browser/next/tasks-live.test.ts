/**
 * The Tasks page over the fixture home, in a real browser: what it asks the server, a row followed
 * by keyboard, and what the live stream changes, which moves nothing. Every test ends by checking
 * that the policy was not violated and that every request was a GET (`shell-support.ts`). Its
 * states and its sizes: `tasks.test.ts`.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { TasksResponse } from "../../../src/ui/server/api-types.js";
import { appendError, taskId } from "../app/support-tasks.js";
import { pathOf, servedShell } from "./shell-support.js";
import { settled } from "./support.js";
import { boxesOf } from "./tasks-support.js";

const { on, served, factory } = servedShell();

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
          // The stream's first word has everything read again, early or late as the machine has it
          // (data/live.ts): with a stream that says nothing, what is asked is what the page itself asks.
          await page.route("**/api/live", (route) =>
            route.fulfill({
              contentType: "text/event-stream",
              body: ": quiet\n\n",
            }),
          );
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
