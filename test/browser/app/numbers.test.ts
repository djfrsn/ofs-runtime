/**
 * Numbers on the new page in a real browser: the fixture's values with their definitions, a
 * number's link to exactly the tasks behind it, the range, scope and split controls with the
 * keyboard only, an empty range, "all", refused requests by class, an unreadable factory, and the
 * navigation. Ported from "numbers" of `../ui.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MARKUP_SCRIPT } from "../../../src/ui/fixture/make-fixture-home.js";
import { watchedPage, type Setup, type Watched } from "../helpers.js";
import { expectClean, mainText, open, setupApp } from "./support.js";
import {
  WAIT,
  factoryId,
  focusOutline,
  type FactoryRole,
} from "./support-factory.js";

let s: Setup;
const f = (role: FactoryRole) => factoryId(s, role);

beforeAll(async () => {
  s = await setupApp();
}, 120_000);
afterAll(async () => {
  await s?.close();
});

/** The value shown for one number, by the key the view marks it with. */
const value = (w: Watched, key: string) =>
  w.page
    .locator(`[data-number="${key}"] [data-slot="number-value"]`)
    .first()
    .innerText();

/** The rows of the task list. */
const taskRows = (w: Watched) =>
  w.page.getByRole("table", { name: "Tasks" }).locator("tbody tr");

/** The line under the view's title: how many tasks finished, and when. */
const summary = (w: Watched) => w.page.locator("main").getByRole("status");

async function fixtureValues(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/numbers", "Tasks that finished");
    expect(await value(w, "completed")).toBe("5");
    expect(await value(w, "failed")).toBe("1");
    expect(await value(w, "cancelled")).toBe("1");
    expect(await value(w, "costSum")).toBe("$0.73");
    expect(await value(w, "costMedian")).toBe("$0.12");
    expect(await value(w, "costTasksNotReported")).toBe("0");
    expect(await value(w, "costTurnsNotReported")).toBe("9");
    expect(await value(w, "gateAnswers")).toBe("8");
    expect(await value(w, "gateAnswersPerson")).toBe("1");
    expect(await value(w, "gateAnswersNonInteractive")).toBe("7");
    expect(await value(w, "kickbacks")).toBe("1");
    expect(await value(w, "retries")).toBe("1");
    expect(await value(w, "cancels")).toBe("1");
    expect(await value(w, "clean")).toBe("60%");
    expect(await value(w, "ttcMedian")).toBe("50s");
    expect(await value(w, "ttcP90")).toBe("4h 30m");
    expect(await value(w, "rejectedOutputs")).toBe("7");
    const text = await mainText(w);
    // Rework by stage, failed checks by name, denials by command.
    expect(text).toContain("change-file");
    expect(text).toContain("rm -rf build && npm run build");
    expect(text).toMatch(/implement/);
    // Every number carries the one line the code computes it by.
    expect(text).toContain(
      "A task counts in a range by the time of its last terminal event",
    );
    expect(text).toContain(
      "a turn whose adapter reported no cost is never counted as zero",
    );
    expect(
      await w.page.locator('[data-slot="number-definition"]').count(),
    ).toBeGreaterThanOrEqual(17);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function markupAsText(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/numbers", "Permission denials");
    await expect.poll(() => mainText(w), WAIT).toContain(MARKUP_SCRIPT);
    expect(await w.page.locator("main script").count()).toBe(0);
    expect(await w.page.locator("main img").count()).toBe(0);
    // Open the example that holds it, so it is on screen and not only in the markup.
    await w.page
      .getByRole("row", { name: /^echo/ })
      .getByText(/^\d+ examples?$/)
      .click();
    await w.page.getByText(MARKUP_SCRIPT, { exact: false }).first().waitFor();
    expect(await w.page.locator("main script").count()).toBe(0);
    expect(await w.page.locator("main img").count()).toBe(0);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function linksToTasks(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/numbers", "Tasks that finished");
    const link = w.page
      .locator('[data-number="completed"]')
      .getByRole("link")
      .first();
    expect(await link.getAttribute("href")).toMatch(/^#\/tasks\?ids=/);
    await link.click();
    await w.page
      .getByText("These are the 5 tasks behind one number or one pattern")
      .waitFor();
    await expect.poll(() => taskRows(w).count(), WAIT).toBe(5);
    // The filter can be dropped again, and the whole list comes back.
    await w.page.getByRole("button", { name: "Show every task again" }).click();
    await expect.poll(() => taskRows(w).count(), WAIT).toBe(12);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function controlsByKeyboard(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/numbers", "Tasks that finished");
    const reached = new Set<string>();
    for (let i = 0; i < 40 && reached.size < 3; i += 1) {
      await w.page.keyboard.press("Tab");
      const id = await w.page.evaluate<string | null>(
        "document.activeElement && document.activeElement.id",
      );
      if (id !== null && ["n-range", "n-factory", "n-split"].includes(id)) {
        reached.add(id);
        expect(await focusOutline(w.page)).not.toBe("none");
      }
    }
    expect([...reached].toSorted()).toEqual([
      "n-factory",
      "n-range",
      "n-split",
    ]);
    // Each control changes what is counted, and the address follows it.
    await w.page
      .getByRole("combobox", { name: "Split" })
      .selectOption("adapter");
    await w.page.getByRole("heading", { name: /Adapter: codex/ }).waitFor();
    expect(w.page.url()).toContain("split=adapter");
    await w.page
      .getByRole("combobox", { name: "Scope" })
      .selectOption(f("docs"));
    await expect.poll(() => value(w, "completed"), WAIT).toBe("2");
    expect(w.page.url()).toContain(`factory=${f("docs")}`);
    await w.page.getByRole("combobox", { name: "Range" }).selectOption("today");
    await w.page.getByText("No task finished in this range").waitFor();
    expect(w.page.url()).toContain("range=today");
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function emptyRange(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/numbers?range=today", "No task finished in this range");
    const text = await mainText(w);
    expect(text).toContain("7 tasks finished in this scope in all");
    expect(await w.page.locator("[data-number]").count()).toBe(0);
    expect(await w.page.getByRole("table").count()).toBe(0);
    // A dead end is no answer: the next wider range that has something is one click away.
    expect(text).toContain("7 tasks finished in it.");
    await w.page.locator('[data-key="range:7d"]').click();
    await w.page.getByText("Tasks that finished").first().waitFor();
    expect(w.page.url()).toContain("range=7d");
    await expect.poll(() => value(w, "completed"), WAIT).toBe("5");
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function allTime(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/numbers?range=all", "Tasks that finished");
    await expect
      .poll(async () => (await summary(w).textContent()) ?? "", WAIT)
      .toContain(
        "all time · first finished 2026-03-02, last finished 2026-03-07",
      );
    expect((await summary(w).textContent()) ?? "").not.toContain("1970");
    expect(await mainText(w)).not.toContain("1970-01-01");
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function denialsByClass(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/numbers?range=all", "Permission denials");
    const names = w.page.locator('[data-slot="denial-name"]');
    // The class of the command, not the command: one row for every `rm …`, one for every `echo …`.
    expect(await names.allTextContents()).toEqual(["echo", "rm"]);
    // One line per row, and no path of this machine in a label.
    const oneLine = await names
      .first()
      .evaluate((el) =>
        Math.round(
          Number.parseFloat(
            el.ownerDocument.defaultView.getComputedStyle(el).lineHeight,
          ) || 0,
        ),
      );
    expect(oneLine).toBeGreaterThan(0);
    for (const name of await names.all()) {
      const box = await name.boundingBox();
      expect(Math.round(box?.height ?? 0)).toBeLessThanOrEqual(oneLine + 2);
      expect((await name.textContent()) ?? "").not.toContain("/");
    }
    // The row opens on the requests as they were asked.
    const row = w.page.getByRole("row", { name: /^rm/ });
    await row.getByText(/^\d+ examples?$/).click();
    const examples = row.getByRole("listitem");
    await examples.first().waitFor({ state: "visible" });
    expect(await examples.allTextContents()).toEqual([
      "rm -rf build && npm run build",
    ]);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function unreadable(): Promise<void> {
  const w = await watchedPage(s);
  try {
    // The fixture's stores are all readable, so the server's answer is changed into the one a
    // factory of a newer schema gets. The page must say it, as text. A key given twice in JSON is
    // read as its last value, so the answer's own keys are overridden by appending.
    await w.page.route(
      (url) => url.pathname === "/api/numbers",
      async (r) => {
        const real = await r.fetch();
        const body = (await real.text()).replace(
          /\}\s*$/,
          ',"unreadable":{"kind":"schema","message":"the state of docs-site is schema 99, newer than this runtime"},"tasks":0,"finishedEver":0,"groups":[],"denials":[]}',
        );
        await r.fulfill({ response: real, body });
      },
    );
    await open(
      s,
      w,
      `#/numbers?factory=${f("docs")}`,
      "the state of this factory cannot be read",
    );
    const text = await mainText(w);
    expect(text).toContain("newer than this runtime");
    // No number is shown at all: not one zero.
    expect(await w.page.locator("[data-number]").count()).toBe(0);
    // The scope control is still there, so another factory can be chosen.
    expect(
      await w.page.getByRole("combobox", { name: "Scope" }).inputValue(),
    ).toBe(f("docs"));
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function reachedFromNavigation(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/", "Needs you");
    const nav = w.page.getByRole("navigation", { name: "Views" });
    await nav.getByRole("link", { name: "Numbers" }).click();
    await w.page.getByRole("heading", { name: "Numbers", level: 1 }).waitFor();
    expect(w.page.url()).toContain("#/numbers");
    expect(
      await nav.locator('[aria-current="page"]').getAttribute("title"),
    ).toBe("Numbers");
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

describe("numbers", () => {
  it(
    "shows the numbers of the fixture, each with its definition and a link to the tasks behind it",
    fixtureValues,
  );
  it(
    "a value from the log that holds markup is shown as text, and nothing runs",
    markupAsText,
  );
  it("a number links to exactly the tasks behind it", linksToTasks);
  it(
    "the range, scope and split controls are reachable with the keyboard and change the numbers",
    controlsByKeyboard,
  );
  it(
    "a range in which nothing finished says so and shows no number as a zero",
    emptyRange,
  );
  it(
    "“all” says all time with the dates of the first and the last finish, never 1970",
    allTime,
  );
  it(
    "refused requests are grouped by the class of the request, one line each, with the commands behind them",
    denialsByClass,
  );
  it(
    "a factory whose state cannot be read says why, instead of showing an empty range",
    unreadable,
  );
  it(
    "the navigation reaches it and marks it as the page shown",
    reachedFromNavigation,
  );
});
