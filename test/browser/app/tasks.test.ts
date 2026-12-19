/**
 * The task list and the board of the new page over the fixture home: the rows, the filters in
 * the address, the free text that `/` focuses, the board's columns; a `running` task that no
 * runtime process runs, in the list, on the board and on its page; the Finished column and its
 * sort; the status meanings and the one definition of rework. Ported from `ui.test.ts` ("views
 * show the fixture" and "what the page says in words").
 */
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Setup } from "../helpers.js";
import { open, setupApp } from "./support.js";
import {
  focused,
  onPage,
  taskId,
  textOf,
  whileRuntimeRuns,
} from "./support-tasks.js";

let s: Setup;
const t = (name: string) => taskId(s, name);

beforeAll(async () => {
  s = await setupApp();
}, 120_000);
afterAll(async () => {
  await s?.close();
});

const READY = "Translate the footer into German";

/** The line beside the heading: how many tasks are shown, of how many, in what order. */
const countLine = (page: Page) =>
  page.getByRole("main").getByRole("status").first();

/** The body rows of the task table. */
const rows = (page: Page) =>
  page.getByRole("table", { name: "Tasks" }).locator("tbody").getByRole("row");

/** The board's columns: each is named by its stage and the number of its tasks. */
const columns = (page: Page) =>
  page
    .getByRole("list", { name: "Tasks by stage" })
    .getByRole("listitem", { name: /: \d+ tasks?$/ });

/** The status label of a task's row in the list. */
const rowStatus = (page: Page, id: string) =>
  rows(page)
    .filter({ has: page.getByRole("link", { name: id, exact: true }) })
    .locator('[data-slot="status-label"]');

/** The Finished cell of each row, in the order shown. */
const finished = (page: Page) =>
  page
    .getByRole("table", { name: "Tasks" })
    .locator('tbody td[data-column="finished"]')
    .allTextContents();

describe("views show the fixture", () => {
  it('tasks: list, filters, free text, board; "/" focuses the filter', async () => {
    await onPage(s, async (w) => {
      await open(s, w, "#/tasks", READY);
      expect(await rows(w.page).count()).toBe(12);
      expect(await textOf(countLine(w.page))).toBe("12 of 12 tasks");
      await w.page.keyboard.press("/");
      expect(await focused(w.page).getAttribute("aria-label")).toBe(
        "Filter tasks by text",
      );
      await w.page.keyboard.type("gift");
      await expect.poll(() => rows(w.page).count()).toBe(1);
      expect(await textOf(rows(w.page))).toContain(
        "Add a gift message field to checkout",
      );
      // The text filter is in the address, so the narrowed list can be linked.
      await expect.poll(() => w.page.url()).toContain("q=gift");
      await open(s, w, "#/tasks?status=failed", "Rename the checkout button");
      await expect.poll(() => rows(w.page).count()).toBe(1);
      expect(await textOf(rows(w.page))).toMatch(/failed/);
      expect(
        await w.page.getByRole("combobox", { name: "Status" }).inputValue(),
      ).toBe("failed");
      await open(s, w, "#/tasks?view=board", READY);
      await expect
        .poll(() => columns(w.page).count())
        .toBeGreaterThanOrEqual(3);
      // The layout is a segmented control: Board is the chosen one.
      expect(
        await w.page
          .getByRole("radio", { name: "Board" })
          .getAttribute("aria-checked"),
      ).toBe("true");
    });
  });
});

describe("what the page says in words", () => {
  it("a task shown as running while nothing runs it says so in the list, on the board and on its page", async () => {
    await onPage(s, async (w) => {
      const id = t("running");
      await open(s, w, "#/tasks", READY);
      expect(await textOf(rowStatus(w.page, id))).toBe(
        "running · no runtime process",
      );
      await open(s, w, "#/tasks?view=board", READY);
      const card = w.page
        .getByRole("list", { name: "Tasks by stage" })
        .getByRole("link", { name: new RegExp(id) });
      await card.waitFor();
      expect(await textOf(card.locator('[data-slot="status-label"]'))).toBe(
        "running · no runtime process",
      );
      await open(s, w, `#/task/${id}`, "Agent turn asked");
      const head = w.page.getByRole("region", { name: id });
      expect(
        await textOf(head.locator('[data-slot="status-label"]').first()),
      ).toBe("running · no runtime process");
      // A live runtime process: the status is the plain one again.
      await whileRuntimeRuns(s, async () => {
        await open(s, w, "#/tasks", READY);
        await expect
          .poll(() => textOf(rowStatus(w.page, id)), { timeout: 10_000 })
          .toBe("running");
      });
    });
  });

  it("the task list has a Finished column, sorts by it newest first, and keeps the sort in the address", async () => {
    await onPage(s, async (w) => {
      await open(s, w, "#/tasks", READY);
      // Empty for a task that has not finished, a stamp for one that has.
      expect((await finished(w.page)).some((x) => x === "")).toBe(true);
      const sort = w.page.getByRole("button", { name: "Finished" });
      expect(await sort.getAttribute("aria-pressed")).toBe("false");
      await sort.click();
      await expect.poll(() => w.page.url()).toContain("sort=finished");
      await expect.poll(() => sort.getAttribute("aria-pressed")).toBe("true");
      const sorted = await finished(w.page);
      const times = sorted.filter((x) => x !== "");
      expect(times.length).toBeGreaterThan(3);
      expect(times).toEqual(times.toSorted().toReversed());
      // Everything that has not finished stands after everything that has.
      expect(sorted.slice(times.length).every((x) => x === "")).toBe(true);
      expect(await textOf(countLine(w.page))).toContain(
        "newest finished first",
      );
      // The column header says how the list is sorted.
      expect(
        await w.page
          .getByRole("columnheader", { name: "Finished" })
          .getAttribute("aria-sort"),
      ).toBe("descending");
      // The address carries the sort: the same list comes back on its own, after a reload.
      await w.page.goto(`${s.base}/#/tasks?sort=finished`);
      await w.page.reload();
      await w.page.getByText(READY).first().waitFor();
      expect(await sort.getAttribute("aria-pressed")).toBe("true");
      expect(await finished(w.page)).toEqual(sorted);
    });
  });

  it("the status meaning under the status label is not cut off, and Rework says what it counts", async () => {
    await onPage(s, async (w) => {
      await open(s, w, "#/tasks", READY);
      // Nothing is clipped: each meaning fits the box it is drawn in, wrapped over as many lines
      // as it needs.
      const clipped = await w.page.evaluate<string[]>(
        `[...document.querySelectorAll('main tbody [data-slot="status-meaning"]')]
          .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
          .map((el) => el.textContent)`,
      );
      expect(clipped).toEqual([]);
      const meanings = await rows(w.page)
        .locator('[data-slot="status-meaning"]')
        .allTextContents();
      expect(meanings).toContain("waits for a person to answer a gate");
      expect(meanings).toContain(
        "stopped on an error or a limit; ofs retry continues it",
      );
      // One definition of rework, stated in the list and in the Numbers view.
      const legend = await textOf(
        w.page.locator("main p").filter({ hasText: /^Rework: / }),
      );
      expect(legend).toContain("stage visits above one");
      expect(legend).toContain(
        "A retry, a rejected output and a failed check are counted on their own and are not rework.",
      );
      const definition = legend.replace(/^Rework: /, "");
      // A zero says what it counts, in the same words: in its tooltip and in the column's.
      expect(
        await w.page
          .getByRole("columnheader", { name: "Rework" })
          .getAttribute("title"),
      ).toBe(definition);
      expect(
        await rows(w.page)
          .first()
          .getByTitle(definition, { exact: true })
          .count(),
      ).toBe(1);
      await open(s, w, "#/numbers?range=all", "Tasks that finished");
      expect(
        await textOf(w.page.locator('[data-number="reworkMeaning"]')),
      ).toBe(definition);
    });
  });
});
