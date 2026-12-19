/**
 * The control room in a real browser over the fixture home: each view's content, log text shown
 * as text, no request leaving the origin, no CSP violation or console error, live updates,
 * keyboard-only copy of a gate's answer command, axe in light and dark, and screenshots.
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import { MachineState } from "../../src/runtime/machine.js";
import { ReadHome } from "../../src/runtime/read.js";
import {
  FIXTURE_NOW,
  makeFixtureHome,
  MARKUP_IMAGE,
  MARKUP_SCRIPT,
} from "../../src/ui/fixture/make-fixture-home.js";
import { startUiServer } from "../../src/ui/server/server.js";
import {
  DOC_SHOTS,
  SHOTS,
  setup,
  TEMP_BASE,
  WEB_ROOT,
  watchedPage,
  type Setup,
  type Watched,
} from "./helpers.js";

let s: Setup;
const t = (role: string) => s.manifest.tasks[role] as string;
const g = (role: string) => s.manifest.gates[role] as string;

beforeAll(async () => {
  s = await setup();
}, 120_000);
afterAll(async () => {
  await s?.close();
});

/** Opens a hash route on a strict page and waits until the view has rendered. */
async function open(w: Watched, route: string, ready: string): Promise<void> {
  await w.page.goto(`${s.base}/${route}`);
  await w.page
    .getByText(ready, { exact: false })
    .first()
    .waitFor({ timeout: 10_000 });
}

/** The text of the view, off-screen timeline groups included (they use content-visibility: auto, which innerText skips). */
async function mainText(w: Watched): Promise<string> {
  return (await w.page.locator("main").textContent()) ?? "";
}

async function expectClean(w: Watched): Promise<void> {
  expect(w.outside, "requests to another origin").toEqual([]);
  expect(w.consoleErrors, "console errors").toEqual([]);
  expect(w.dialogs, "dialogs").toEqual([]);
  expect(await w.csp(), "CSP violations").toEqual([]);
}

const f = (role: "storefront" | "docs" | "release") =>
  s.manifest.factories[role].id;

const VIEWS: {
  name: string;
  route: () => string;
  ready: string;
  settle?: (page: Page) => Promise<void>;
}[] = [
  { name: "overview", route: () => "#/", ready: "Needs you" },
  {
    name: "tasks",
    route: () => "#/tasks",
    ready: "Translate the footer into German",
  },
  {
    name: "board",
    route: () => "#/tasks?view=board",
    ready: "Translate the footer into German",
  },
  {
    name: "inbox",
    route: () => "#/inbox",
    ready: "Open gates",
    // The evidence sheet is a frame of its own, on the one gate whose task has an approved proof
    // plan: wait until it has rendered and bring it into the window, so the picture shows the
    // sheet and not an empty slot or the top of the page.
    settle: async (page) => {
      const frame = page.locator("iframe.sheet-frame").first();
      await frame.waitFor();
      await page
        .frameLocator("iframe.sheet-frame")
        .first()
        .locator("h1")
        .waitFor({ timeout: 10_000 });
      await frame.scrollIntoViewIfNeeded();
      // A little above it, so the heading that names it is in the picture too.
      await page.evaluate("window.scrollBy(0, -140)");
    },
  },
  {
    name: "map",
    route: () => `#/factory/${f("storefront")}`,
    ready: "This machine can run this factory",
  },
  {
    name: "map-scopes",
    route: () => `#/factory/${f("release")}?stage=verify`,
    ready: "A criterion failed and nobody waived it",
  },
  // A review stage: who reviews is a list of candidates, not one model.
  {
    name: "map-review",
    route: () => `#/factory/${f("docs")}?stage=review`,
    ready: "Who reviews",
  },
  { name: "numbers", route: () => "#/numbers", ready: "Tasks that finished" },
  { name: "measure", route: () => "#/measure", ready: "Scorers" },
  {
    name: "improve",
    route: () => `#/improve?factory=${f("docs")}`,
    ready: "Candidates",
  },
  {
    name: "task-gate",
    route: () => `#/task/${t("waiting")}`,
    ready: "Gate ship opened",
  },
  {
    name: "task-kickback",
    route: () => `#/task/${t("kickback")}`,
    ready: "Kickback",
  },
  {
    name: "task-proof",
    route: () => `#/task/${t("proofSecond")}`,
    ready: "Score Clarity",
  },
];

describe("views show the fixture", () => {
  it("overview: the gates that need a person, failed tasks, factory cards, run slots", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/", "Needs you");
      const text = await w.page.locator("main").innerText();
      expect(text).toContain("Ship this change to the storefront?");
      expect(text).toContain("Approve the proof plan?");
      expect(text).toContain(`ofs answer ${g("waitingShip")} approve`);
      expect(text).toContain(`ofs answer ${g("docsWaitingPlan")} revise`);
      expect(text).toMatch(
        /Only a person answers a gate, in their own terminal/,
      );
      expect(text).toContain(t("failed"));
      expect(text).toContain("example-org/storefront");
      expect(text).toContain("docs-site");
      expect(text).toMatch(/0 of 2\s+run slots in use/);
      expect(text).toContain("ofs start");
      // The older gate comes first.
      expect(text.indexOf("Ship this change")).toBeLessThan(
        text.indexOf("Approve the proof plan?"),
      );
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it('tasks: list, filters, free text, board; "/" focuses the filter', async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/tasks", "Translate the footer into German");
      expect(await w.page.locator("tbody tr").count()).toBe(12);
      await w.page.keyboard.press("/");
      expect(
        await w.page.evaluate(
          "document.activeElement && document.activeElement.hasAttribute('data-filter')",
        ),
      ).toBe(true);
      await w.page.keyboard.type("gift");
      await expect.poll(() => w.page.locator("tbody tr").count()).toBe(1);
      expect(await w.page.locator("tbody").innerText()).toContain(
        "Add a gift message field to checkout",
      );
      await open(w, "#/tasks?status=failed", "Rename the checkout button");
      expect(await w.page.locator("tbody tr").count()).toBe(1);
      expect(await w.page.locator("tbody").innerText()).toMatch(/failed/);
      await open(w, "#/tasks?view=board", "Translate the footer into German");
      expect(await w.page.locator(".board-col").count()).toBeGreaterThanOrEqual(
        3,
      );
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("task at a gate: markup in a reply is shown as text, nothing runs and nothing loads", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, `#/task/${t("waiting")}`, "Gate ship opened");
      const text = await mainText(w);
      expect(text).toContain(MARKUP_SCRIPT);
      expect(text).toContain(MARKUP_IMAGE);
      expect(text).toContain(`ofs answer ${g("waitingShip")} reject`);
      // Unfold the reply in place: still text.
      await w.page
        .getByRole("button", { name: /Show reply/ })
        .last()
        .click();
      await w.page.getByText("is escaped before it is shown").last().waitFor();
      expect(await w.page.locator("img").count()).toBe(0);
      expect(await w.page.locator("main script").count()).toBe(0);
      await w.page.waitForTimeout(300);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("kickback, a gate answer by a non-interactive operator, retry, cancel, denied permission, failed check", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, `#/task/${t("kickback")}`, "Kickback");
      let text = await mainText(w);
      expect(await w.page.locator(".ev.is-kickback").count()).toBe(1);
      expect(text).toContain("Kickback");
      expect(text).toContain(
        "The estimate must use the warehouse zone, not the browser locale.",
      );
      expect(text).toContain("not a person");
      // The fixture's answers come from a non-interactive operator: never labelled a person.
      expect(await w.page.locator(".who-badge.is-person").count()).toBe(0);
      expect(
        await w.page.locator(".who-badge.is-script").count(),
      ).toBeGreaterThanOrEqual(2);
      await open(
        w,
        `#/task/${t("retried")}`,
        "The rounding helper is fixed upstream",
      );
      text = await mainText(w);
      expect(text).toContain(
        "The rounding helper is fixed upstream; try again.",
      );
      await open(w, `#/task/${t("cancelled")}`, "Superseded by");
      expect(await mainText(w)).toContain(
        "Superseded by the image pipeline work.",
      );
      await open(w, `#/task/${t("failed")}`, "gave up after");
      text = await mainText(w);
      expect(text).toMatch(/denied/i);
      expect(text).toContain("rm -rf build && npm run build");
      expect(text).toMatch(/Check change-file failed/);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it('a turn in flight: the timeline says it was started and nothing runs it, and "running" while a runtime process is alive', async () => {
    const w = await watchedPage(s);
    try {
      // The fixture's running task died mid-turn: its implement turn was announced, never answered.
      await open(w, `#/task/${t("running")}`, "Agent turn asked");
      let text = await mainText(w);
      expect(text).toMatch(
        /Turn started 2026-03-08 11:\d\d:\d\d \([^)]+ ago\); no runtime process is running it now/,
      );
      expect(text).toContain("stage implement · attempt 1 · implementer");
      expect(text).not.toContain("Turn running");
      // The same log while an `ofs start` process holds the lock: the turn is running.
      const machine = MachineState.open(s.env, { now: () => FIXTURE_NOW });
      const lock = machine.acquireRuntimeLock();
      try {
        await w.page.reload();
        await w.page
          .getByText(/Turn running since/)
          .waitFor({ timeout: 10_000 });
        text = await mainText(w);
        expect(text).toMatch(
          /Turn running since 2026-03-08 11:\d\d:\d\d \([^)]+ ago\)/,
        );
        expect(text).not.toContain("no runtime process is running it now");
      } finally {
        lock.held?.release();
        machine.close();
      }
      // A task whose turns were all answered shows no note at all.
      await open(w, `#/task/${t("completed")}`, "Task completed");
      expect(await mainText(w)).not.toMatch(/Turn (running|started) /);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("scores say validated or unvalidated; proof and review events; an unknown type and a newer schema show as stored", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, `#/task/${t("proofSecond")}`, "Score Clarity");
      let text = await mainText(w);
      const tagOf = (title: string) =>
        w.page
          .locator(".ev", { hasText: title })
          .locator(".tag")
          .first()
          .textContent();
      expect(await tagOf("Score Docs quality: solid")).toBe("validated");
      expect(await tagOf("Score Clarity: clear")).toBe("unvalidated");
      expect(text).toMatch(/proof plan/i);
      expect(text).toMatch(/codex/);
      await open(w, `#/task/${t("completed")}`, "Unknown event type");
      // Runtime steps are hidden by default; "Other" is shown.
      text = await mainText(w);
      expect(text).toContain("Unknown event type deploy.announced");
      expect(text).toContain("Event stage.ended of schema version 2");
      expect(text).toContain("staging");
      // A deep link to one event marks and scrolls to it.
      await w.page.goto(
        `${s.base}/#/task/${t("completed")}/e-${s.manifest.injected.newerSchema}`,
      );
      await w.page
        .locator(`#e-${s.manifest.injected.newerSchema}.is-target`)
        .waitFor();
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });
});

/**
 * The frictions a first-time reader found: a number that does not say what it counts, a command
 * only a person can run that is not shown, a status that is not the whole truth, a column that
 * was missing, and words that differ from view to view (docs/ui.md).
 */
describe("what the page says in words", () => {
  it("the fixture home is made in a folder of this run’s own, under a temporary folder", () => {
    // `mkdtemp`, so two runs at the same time never share one; no fixed path is in the tests.
    expect(s.dir.startsWith(TEMP_BASE)).toBe(true);
    expect([tmpdir(), "/tmp"]).toContain(TEMP_BASE);
    expect(s.dir).toMatch(/[/\\]ofs-control-room-[^/\\]{4,}[/\\]fixture$/);
    // The home of this run is inside that folder (the path may be the resolved one: /var → /private/var).
    expect(s.manifest.home).toMatch(
      /[/\\]ofs-control-room-[^/\\]{4,}[/\\]fixture[/\\]home$/,
    );
  });

  it("“Needs you” says what it counts, the title carries the count, and a failed task shows its retry command", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/", "Needs you");
      // Three open gates and one failed task: the strip says both, in the words of the two lists
      // under it and of the navigation's badge.
      expect(await w.page.locator(".needs-you .count-what").innerText()).toBe(
        "3 open gates · 1 failed task",
      );
      expect(
        await w.page.locator(".needs-you .count-badge").first().innerText(),
      ).toBe("4");
      // The document title carries the same count while it is above zero.
      await expect
        .poll(() => w.page.title())
        .toBe("(4) Overview · ofs control room");
      const text = await w.page.locator("main").innerText();
      expect(text).toContain(`ofs retry ${t("failed")}`);
      expect(text).toContain(
        "Only a person retries a task, in their own terminal.",
      );
      // The same copy widget the gates use.
      expect(
        await w.page
          .locator(
            `.retry-block button[data-key="copy:ofs retry ${t("failed")}"]`,
          )
          .count(),
      ).toBe(1);
      // The task's own page says the same thing, with the same widget: a reader who followed the
      // link from the strip does not have to go back for the command.
      await open(w, `#/task/${t("failed")}`, "gave up after");
      const page = (await w.page.locator(".task-head").textContent()) ?? "";
      expect(page).toContain(`ofs retry ${t("failed")}`);
      expect(page).toContain(
        "Only a person retries a task, in their own terminal.",
      );
      expect(
        await w.page
          .locator(
            `.task-head .retry-block button[data-key="copy:ofs retry ${t("failed")}"]`,
          )
          .count(),
      ).toBe(1);
      // A task that has not failed carries no retry command.
      await open(w, `#/task/${t("completed")}`, "Task completed");
      expect(await w.page.locator(".retry-block").count()).toBe(0);
      // A view with no count of its own still carries it: the title is the page's, not the view's.
      await open(w, "#/numbers", "Tasks that finished");
      await expect
        .poll(() => w.page.title())
        .toBe("(4) Numbers · ofs control room");
      // It follows the event stream: a new event makes the page ask again. The count itself comes
      // from the server, so the answer is replaced here and an event appended to make it look.
      await w.page.route(
        (url) => url.pathname === "/api/inbox/count",
        (r) =>
          r.fulfill({
            status: 200,
            contentType: "application/json; charset=utf-8",
            body: JSON.stringify({
              now: FIXTURE_NOW,
              open: 3,
              failed: 2,
              needsYou: 5,
            }),
          }),
      );
      const entry = s.home.factories().find((x) => x.name === "storefront");
      if (!entry) throw new Error("storefront");
      const writer = Store.open(
        { name: entry.name, root: entry.path },
        { env: s.env },
      );
      try {
        writer.append(
          t("queued"),
          [
            {
              type: "deploy.announced",
              payload: { note: "appended to make the page ask again" },
            } as never,
          ],
          { runId: rootRunId(t("queued")) },
        );
      } finally {
        writer.close();
      }
      await expect
        .poll(() => w.page.title(), { timeout: 10_000 })
        .toBe("(5) Numbers · ofs control room");
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("the overview says whether a runtime process is alive, and the header badge names the event feed", async () => {
    const w = await watchedPage(s);
    const machine = MachineState.open(s.env, { now: () => FIXTURE_NOW });
    try {
      await open(w, "#/", "Needs you");
      expect(await w.page.locator(".runtime-state").innerText()).toBe(
        "no runtime process: queued and running tasks will not move",
      );
      // The header badge is about this page's feed of events, and says so in its text.
      expect(await w.page.locator(".live-text").innerText()).toBe(
        "event feed: live",
      );
      const lock = machine.acquireRuntimeLock();
      try {
        await w.page.reload();
        await w.page
          .getByText("runtime process running")
          .waitFor({ timeout: 10_000 });
        expect(await w.page.locator(".runtime-state").innerText()).toBe(
          "runtime process running",
        );
      } finally {
        lock.held?.release();
      }
      await expectClean(w);
    } finally {
      machine.close();
      await w.context.close();
    }
  });

  it("a task shown as running while nothing runs it says so in the list, on the board and on its page", async () => {
    const w = await watchedPage(s);
    const machine = MachineState.open(s.env, { now: () => FIXTURE_NOW });
    try {
      const row = () =>
        w.page
          .locator(`tr:has(a[data-key="task:${t("running")}"]) .status`)
          .first();
      await open(w, "#/tasks", "Translate the footer into German");
      expect(await row().textContent()).toBe("running · no runtime process");
      await open(w, "#/tasks?view=board", "Translate the footer into German");
      expect(
        await w.page
          .locator(`a[data-key="card:${t("running")}"] .status`)
          .textContent(),
      ).toBe("running · no runtime process");
      await open(w, `#/task/${t("running")}`, "Agent turn asked");
      expect(
        await w.page.locator(".task-title-row .status").textContent(),
      ).toBe("running · no runtime process");
      // A live runtime process: the status is the plain one again.
      const lock = machine.acquireRuntimeLock();
      try {
        await open(w, "#/tasks", "Translate the footer into German");
        expect(await row().textContent()).toBe("running");
      } finally {
        lock.held?.release();
      }
      await expectClean(w);
    } finally {
      machine.close();
      await w.context.close();
    }
  });

  it("the task list has a Finished column, sorts by it newest first, and keeps the sort in the address", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/tasks", "Translate the footer into German");
      const finished = () =>
        w.page.locator("tbody .c-finished").allInnerTexts();
      // Empty for a task that has not finished, a stamp for one that has.
      expect((await finished()).some((x) => x === "")).toBe(true);
      await w.page.locator('[data-key="sort:finished"]').click();
      await expect.poll(() => w.page.url()).toContain("sort=finished");
      const sorted = await finished();
      const times = sorted.filter((x) => x !== "");
      expect(times.length).toBeGreaterThan(3);
      expect(times).toEqual([...times].sort().reverse());
      // Everything that has not finished stands after everything that has.
      expect(sorted.slice(times.length).every((x) => x === "")).toBe(true);
      // The address carries the sort: the same list comes back on its own.
      await open(
        w,
        "#/tasks?sort=finished",
        "Translate the footer into German",
      );
      expect(
        await w.page
          .locator('[data-key="sort:finished"]')
          .getAttribute("aria-pressed"),
      ).toBe("true");
      expect(await finished()).toEqual(sorted);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("the status meaning under the status label is not cut off, and Rework says what it counts", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/tasks", "Translate the footer into German");
      // Nothing is clipped: each meaning fits the box it is drawn in, wrapped over as many lines
      // as it needs.
      const clipped =
        (await w.page.evaluate(`[...document.querySelectorAll('.c-status .status-meaning')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
        .map((el) => el.textContent)`)) as string[];
      expect(clipped).toEqual([]);
      const meanings = await w.page
        .locator("tbody .c-status .status-meaning")
        .allInnerTexts();
      expect(meanings).toContain("waits for a person to answer a gate");
      expect(meanings).toContain(
        "stopped on an error or a limit; ofs retry continues it",
      );
      // One definition of rework, stated in the list and in the Numbers view.
      const legend = await w.page.locator(".list-legend").innerText();
      expect(legend).toContain("stage visits above one");
      expect(legend).toContain(
        "A retry, a rejected output and a failed check are counted on their own and are not rework.",
      );
      // A zero says what it counts, in the same words.
      expect(
        await w.page
          .locator("tbody tr")
          .first()
          .locator("td")
          .nth(8)
          .getAttribute("title"),
      ).toContain("stage visits above one");
      await open(w, "#/numbers?range=all", "Tasks that finished");
      expect(
        await w.page.locator('[data-number="reworkMeaning"]').innerText(),
      ).toBe(legend.replace(/^Rework: /, ""));
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("a task page lists each stage visit with who ran it, its checks and its cost, and links into the timeline", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, `#/task/${t("kickback")}`, "Kickback");
      await w.page.locator(".visit-row").first().waitFor();
      const rows = await w.page.locator(".visit-row").allTextContents();
      expect(rows.length).toBe(5);
      expect(rows[0]).toContain("plan");
      expect(rows[0]).toContain("visit 1");
      expect(rows[0]).toMatch(/planner on \S+ \/ \S+/);
      // The second visit of a stage is marked as rework, as the timeline group is.
      expect(rows[2]).toContain("rework");
      // The link scrolls the timeline to that visit.
      await w.page.locator(".visit-link").nth(2).click();
      await expect.poll(() => w.page.url()).toMatch(/\/e-e-/);
      await w.page.locator(".ev.is-target").waitFor();
      // A check of a visit carries its final result.
      await open(w, `#/task/${t("failed")}`, "gave up after");
      const check =
        (await w.page.locator(".visit-check").first().textContent()) ?? "";
      expect(check).toContain("change-file");
      // The result that stood comes first, then that it had failed before in the same visit.
      expect(check.indexOf("failed")).toBeLessThan(
        check.indexOf("after failing earlier"),
      );
      expect(check).toContain("3 runs");
      // A review stage names the reviewer the review policy chose, not the role's first mapping.
      await open(w, `#/task/${t("proof")}`, "Stages");
      const review =
        (await w.page
          .locator(".visit-row", { hasText: "review" })
          .first()
          .textContent()) ?? "";
      expect(review).toContain("reviewed by codex / fixture-reviewer");
      expect(review).toContain("the review policy chose it");
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("the task header says what Duration measures and what a cost gap is, and a check with no output says so", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, `#/task/${t("completed")}`, "Task completed");
      const head = (await w.page.locator(".task-head").textContent()) ?? "";
      expect(head).toContain(
        "wall time from the task’s creation to its terminal event, waiting included",
      );
      // The same words the Numbers view uses for a turn that reported no cost.
      expect(head).toMatch(/\d+ turns? reported no cost/);
      expect(head).not.toMatch(/\(\d+ not reported\)/);
      // A check whose command printed nothing says so, instead of a button that shows 0 B.
      const text = await mainText(w);
      expect(text).toContain("no output");
      expect(text).not.toContain("Show output (0 B)");
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });
});

describe("the factory map", () => {
  it("draws the blueprint as a graph: a box per stage, the transitions with their conditions, loops as back edges", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, `#/factory/${f("storefront")}`, "Factory map");
      // One box per stage, plus start and end.
      await expect
        .poll(() => w.page.locator(".map-node[data-stage]").count())
        .toBe(3);
      for (const stage of ["plan", "implement", "report"]) {
        expect(
          await w.page.locator(`.map-node[data-stage="${stage}"]`).count(),
          stage,
        ).toBe(1);
      }
      expect(await w.page.locator(".map-term.is-start").count()).toBe(1);
      expect(await w.page.locator(".map-term.is-end").count()).toBe(1);
      // The transition conditions are drawn as text on the graph.
      const graph = (await w.page.locator(".map-svg").textContent()) ?? "";
      expect(graph).toContain("A person approved the change.");
      expect(graph).toContain("fixture-model");
      expect(graph).toContain("implementer");
      // The loop implement -> plan is drawn as a back edge, and it is the only one here.
      expect(await w.page.locator(".map-edge.is-back").count()).toBe(1);
      // The drawing is laid out: nothing sits at 0,0 on top of everything else.
      const boxes = (await w.page.evaluate(
        "Array.from(document.querySelectorAll('.map-node[data-stage] .map-box')).map((r) => [r.getAttribute('x'), r.getAttribute('y')].join(','))",
      )) as string[];
      expect(new Set(boxes).size).toBe(boxes.length);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("shows nested scopes, visit limits, the gate a command opens, what `extends` resolved to, and the workers", async () => {
    const w = await watchedPage(s);
    try {
      await open(
        w,
        `#/factory/${f("release")}`,
        "Triage, a nested build scope",
      );
      const text = await mainText(w);
      // A scope stage is a container holding the stages of its scope.
      expect(
        await w.page.locator('.map-node.is-scope[data-stage="build"]').count(),
      ).toBe(1);
      for (const stage of [
        "triage",
        "clarify",
        "build",
        "compile",
        "verify",
        "release",
        "announce",
        "answer",
      ]) {
        expect(
          await w.page.locator(`.map-node[data-stage="${stage}"]`).count(),
          stage,
        ).toBe(1);
      }
      const graph = (await w.page.locator(".map-svg").textContent()) ?? "";
      expect(graph).toContain("max 3 visits");
      // The worker list, what came from `extends`, and the readiness of this machine.
      expect(text).toContain("warp/core/triage@^1");
      expect(text).toContain("path:../../components");
      expect(text).toContain("warp/core/triage@1.0.0");
      expect(text).toContain("This machine can run this factory");
      expect(text).toMatch(/codex/); // the reviewer role, mapped by the machine config
      expect(text).toContain("runs scope build, compile");
      // A rule the factory adds is shown as the factory's, beside the runtime's own.
      await w.page.locator('.map-node[data-stage="compile"]').click();
      await w.page.locator("#map-stage .map-rule").first().waitFor();
      const rules =
        (await w.page.locator("#map-stage .map-rule-list").textContent()) ?? "";
      expect(rules).toContain("publishing a package is a person’s decision");
      expect(rules).toContain("the factory");
      expect(rules).toContain("the runtime");
      // The list under the graph names every stage and every transition.
      expect(text).toContain("Stages and transitions as a list");
      expect(text).toContain(
        "goes to compile when A criterion failed and nobody waived it.",
      );
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("opens a stage with the keyboard only and shows its definition and recent visits", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, `#/factory/${f("storefront")}`, "Factory map");
      let found = false;
      for (let i = 0; i < 60 && !found; i += 1) {
        await w.page.keyboard.press("Tab");
        found = (await w.page.evaluate(
          "(() => { const a = document.activeElement; return !!a && a.getAttribute('data-stage') === 'implement'; })()",
        )) as boolean;
      }
      expect(found, "the implement stage is reachable with Tab").toBe(true);
      expect(
        await w.page.evaluate(
          "getComputedStyle(document.activeElement).outlineStyle || 'none'",
        ),
      ).toBeTruthy();
      await w.page.keyboard.press("Enter");
      await w.page.getByRole("heading", { name: "implement" }).waitFor();
      const panel = (await w.page.locator("#map-stage").textContent()) ?? "";
      expect(panel).toContain("Make the change and write change.txt.");
      expect(panel).toContain("test -f change.txt");
      expect(panel).toContain("Ship this change to the storefront?");
      expect(panel).toContain("always opens");
      expect(panel).toContain("child");
      // The permission policy its agent runs under, rule by rule, not a description of one.
      expect(panel).toContain("deny by default");
      // The rules are there without a click; the disclosure only lets a person fold them away.
      await w.page.locator("#map-stage .map-rule").first().waitFor();
      const rules =
        (await w.page.locator("#map-stage .map-rule-list").textContent()) ?? "";
      expect(rules).toContain("read inside the workspace");
      expect(rules).toContain("pushing is the runtime’s job, not the agent’s");
      expect(rules).toContain("\\bsudo\\b");
      expect(
        await w.page.locator("#map-stage .map-rule").count(),
      ).toBeGreaterThanOrEqual(8);
      expect(
        await w.page.locator("#map-stage .map-rule.is-deny").count(),
      ).toBeGreaterThanOrEqual(4);
      // Its recent visits link to the tasks that made them.
      await expect
        .poll(() => w.page.locator("#map-stage .map-visit a").count())
        .toBeGreaterThan(0);
      const href = await w.page
        .locator("#map-stage .map-visit a")
        .first()
        .getAttribute("href");
      expect(href).toMatch(/^#\/task\/t-/);
      // The selection is in the address, so the stage can be linked to.
      expect(w.page.url()).toContain("?stage=implement");
      // Closing gives the keyboard back to the box the stage was opened from.
      await w.page.getByRole("button", { name: "Close" }).click();
      await expect.poll(() => w.page.locator("#map-stage").count()).toBe(0);
      expect(
        await w.page.evaluate(
          "document.activeElement && document.activeElement.getAttribute('data-stage')",
        ),
      ).toBe("implement");
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("shows where the tasks are now, with a count on each stage, and follows the event stream", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, `#/factory/${f("storefront")}`, "Where the tasks are");
      // Two tasks sit at `implement` (one running, one at its gate); none at `plan`.
      await expect
        .poll(() =>
          w.page.locator('.map-count.is-on[data-stage="implement"]').count(),
        )
        .toBe(1);
      expect(
        await w.page
          .locator('.map-count[data-stage="implement"] .map-count-text')
          .textContent(),
      ).toBe("2");
      expect(
        await w.page.locator('.map-count.is-on[data-stage="plan"]').count(),
      ).toBe(0);
      expect(
        await w.page
          .locator('.map-node[data-stage="implement"]')
          .getAttribute("aria-label"),
      ).toContain("2 tasks here now");
      const side = (await w.page.locator(".map-side").textContent()) ?? "";
      expect(side).toContain(t("waiting"));
      expect(side).toContain(t("running"));
      expect(side).not.toContain(t("completed"));
      // The count beside the panel's heading says what it counts.
      expect(
        await w.page.locator("#map-live-title .count-what").textContent(),
      ).toBe("2 unfinished tasks of this factory");
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("a review stage says the review policy chooses the reviewer per task, with its candidates in order", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, `#/factory/${f("docs")}?stage=review`, "Who reviews");
      const panel = (await w.page.locator("#map-stage").textContent()) ?? "";
      // Not "runs on codex / fixture-reviewer": the policy picks one of the candidates per task.
      expect(panel).toContain(
        "the reviewer the review policy chooses for each task",
      );
      expect(panel).toContain(
        "The reviewer is chosen for each task by the review policy",
      );
      expect(panel).toContain("(role reviewer)");
      const candidates = await w.page
        .locator("#map-stage .reviewer-candidates li")
        .allTextContents();
      expect(candidates).toEqual([
        "codex · fixture-reviewer family openai",
        "claude-code · fixture-second-reviewer family anthropic",
      ]);
      // The box in the graph and the list under it say the same.
      expect(
        await w.page
          .locator('.map-node[data-stage="review"]')
          .getAttribute("aria-label"),
      ).toContain("the review policy chooses the reviewer for each task");
      // The drawn line is cut to the width of the box, so only its start is asserted here; the
      // whole of it is in the box's name and in the list under the graph.
      expect((await w.page.locator(".map-svg").textContent()) ?? "").toContain(
        "reviewer chosen per",
      );
      expect(
        (await w.page.locator(".map-alt-list").textContent()) ?? "",
      ).toContain("on the reviewer the review policy chooses per task");
      // The workers list says it too, instead of naming the first mapping as the model.
      const worker =
        (await w.page
          .locator(".map-worker", { hasText: "reviewer" })
          .first()
          .textContent()) ?? "";
      expect(worker).toContain(
        "The reviewer is chosen for each task by the review policy",
      );
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("zooms and fits, and the graph scrolls instead of stretching the page", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, `#/factory/${f("release")}`, "Factory map");
      const width = async () =>
        Number((await w.page.locator(".map-svg").getAttribute("width")) ?? "0");
      const canvas = (await w.page.evaluate(
        "document.querySelector('.map-canvas').clientWidth",
      )) as number;
      // It opens fitted: this blueprint is wider than the window, so it is shrunk to it.
      await expect.poll(width).toBeLessThanOrEqual(canvas);
      await w.page.getByRole("button", { name: "Zoom in" }).click();
      const bigger = await width();
      expect(bigger).toBeGreaterThan(canvas);
      await w.page.getByRole("button", { name: "Zoom out" }).click();
      expect(await width()).toBeLessThan(bigger);
      await w.page
        .getByRole("button", { name: "Fit the graph to the window" })
        .click();
      expect(await width()).toBeLessThanOrEqual(canvas);
      expect(await w.page.locator(".map-zoom-value").textContent()).toMatch(
        /^\d+%$/,
      );
      // The page itself never scrolls sideways, however large the blueprint.
      expect(
        await w.page.evaluate(
          "document.documentElement.scrollWidth - document.documentElement.clientWidth",
        ),
      ).toBeLessThanOrEqual(1);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("is reached from the navigation and from each factory card of the overview", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/", "Needs you");
      await w.page
        .locator(`.factory-card a[href="#/factory/${f("docs")}"]`)
        .click();
      await w.page.getByRole("heading", { name: "Factory map" }).waitFor();
      await expect
        .poll(() => w.page.locator("#map-factory").inputValue())
        .toBe(f("docs"));
      expect(
        await w.page.locator('.nav-link[aria-current="page"]').innerText(),
      ).toContain("Map");
      // The picker moves to another factory.
      await w.page.locator("#map-factory").selectOption(f("release"));
      await w.page.getByRole("heading", { name: "release-train" }).waitFor();
      expect(w.page.url()).toContain(`#/factory/${f("release")}`);
      // The Map link means the first registered factory, from whichever factory it is clicked.
      await w.page.locator('.nav-link[href="#/factory"]').click();
      await w.page.getByRole("heading", { name: "storefront" }).waitFor();
      await expect
        .poll(() => w.page.locator("#map-factory").inputValue())
        .toBe(f("storefront"));
      await expect
        .poll(() => w.page.url())
        .toContain(`#/factory/${f("storefront")}`);
      // Clicking it again, already on the first factory, closes the open stage and keeps the graph.
      await w.page.locator('.map-node[data-stage="plan"]').click();
      await expect.poll(() => w.page.url()).toContain("?stage=plan");
      const svg = await w.page.locator(".map-svg").getAttribute("width");
      await w.page.locator('.nav-link[href="#/factory"]').click();
      // The view rewrites the address once it has read the route, so this waits for it to react.
      await expect
        .poll(() => w.page.url())
        .toBe(`${s.base}/#/factory/${f("storefront")}`);
      expect(await w.page.locator("#map-stage").count()).toBe(0);
      expect(await w.page.locator("#map-factory").inputValue()).toBe(
        f("storefront"),
      );
      expect(await w.page.locator(".map-svg").getAttribute("width")).toBe(svg);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("says this machine cannot run the factory when a mapped checkout is gone, and still draws the graph", async () => {
    const w = await watchedPage(s);
    const checkout = join(s.dir, "repos", "platform");
    const away = `${checkout}.away`;
    renameSync(checkout, away);
    try {
      await open(w, `#/factory/${f("release")}`, "cannot run this factory");
      const side = (await w.page.locator(".map-side").textContent()) ?? "";
      expect(side).toContain("The checkout of example-org/platform is gone");
      expect(side).toContain("ofs checkout example-org/platform <directory>");
      expect(await w.page.locator(".map-readiness.is-blocked").count()).toBe(1);
      // The files are fine, so the blueprint is still drawn.
      expect(
        await w.page.locator('.map-node[data-stage="compile"]').count(),
      ).toBe(1);
      await expectClean(w);
    } finally {
      renameSync(away, checkout);
      await w.context.close();
    }
  });

  it("shows the diagnostics instead of a graph when the factory does not load, never a blank page", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ofs-ui-browser-broken-"));
    try {
      const manifest = await makeFixtureHome(join(dir, "fx"));
      const env = { ...process.env, OFS_HOME: manifest.home };
      const home = new ReadHome({ env, now: () => FIXTURE_NOW });
      const entry = home.registered().find((e) => e.name === "release-train");
      if (!entry) throw new Error("release-train");
      writeFileSync(
        join(entry.path, "factory.yaml"),
        'schemaVersion: "0.2.0"\nname: release-train\nblueprint:\n  worker: nobody\n  start:\n    to: nowhere\n',
      );
      const server = await startUiServer({
        home,
        port: 0,
        webRoot: WEB_ROOT,
        now: () => FIXTURE_NOW,
        offsetMinutes: () => 0,
      });
      const context = await s.browser.newContext({
        viewport: { width: 1360, height: 900 },
      });
      try {
        const page = await context.newPage();
        await page.goto(
          `http://127.0.0.1:${server.port}/#/factory/${entry.id}`,
        );
        await page.getByText("does not load").waitFor();
        const text = (await page.locator("main").textContent()) ?? "";
        expect(text).toContain("ofs validate");
        expect(text).toMatch(/blueprint|worker/);
        expect(await page.locator(".map-svg").count()).toBe(0);
        expect(await page.locator(".map-diagnostic").count()).toBeGreaterThan(
          0,
        );
      } finally {
        await context.close();
        await server.close();
        home.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});

describe("inbox", () => {
  it("shows every open gate with the question, the answers, the request, the outputs, the commits and the command", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/inbox", "Open gates");
      const text = await mainText(w);
      expect(text).toContain("Ship this change to the storefront?");
      expect(text).toContain("Publish this documentation change?");
      expect(text).toContain("Approve the proof plan?");
      // The task's request, and the outputs the stage had accepted.
      expect(text).toContain("Add a gift message field to checkout");
      expect(text).toContain("Document the webhook retry limits");
      expect(text).toContain("Accepted outputs of stage implement");
      expect(text).toContain("Added the field");
      // Commits with their changed paths.
      expect(text).toContain("change.txt");
      expect(text).toContain("docs/limits.md");
      expect(text).toContain("example-org/storefront");
      // The exact commands, and who may answer.
      expect(text).toContain(`ofs answer ${g("waitingShip")} approve`);
      expect(text).toContain(`ofs answer ${g("waitingShip")} reject`);
      expect(text).toContain(`ofs answer ${g("proofWaitingPublish")} publish`);
      expect(text).toContain(`ofs answer ${g("docsWaitingPlan")} revise`);
      expect(text).toMatch(
        /Only a person answers a gate, in their own terminal/,
      );
      // Oldest first.
      expect(text.indexOf("Ship this change")).toBeLessThan(
        text.indexOf("Publish this documentation change?"),
      );
      expect(text.indexOf("Publish this documentation change?")).toBeLessThan(
        text.indexOf("Approve the proof plan?"),
      );
      // Markup in the log is text, never markup: the gate card of the gift-message task.
      expect(text).toContain(MARKUP_SCRIPT);
      expect(await w.page.locator("main script").count()).toBe(0);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("shows the answered gates, newest first, with the words and never as a person; more load on demand", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/inbox", "Answered gates");
      expect(await w.page.locator(".answered-row").count()).toBe(9);
      const text = await mainText(w);
      expect(text).toContain(
        "The estimate must use the warehouse zone, not the browser locale.",
      );
      expect(text).toContain("Showing 9 of 9 answered gates.");
      // Every answer of the fixture but one is a non-interactive operator's, and is never
      // labelled a person; the one the fixture records as typed at a terminal is.
      expect(
        await w.page.locator(".answered-row .who-badge.is-person").count(),
      ).toBe(1);
      expect(
        await w.page.locator(".answered-row .who-badge.is-script").count(),
      ).toBe(8);
      expect(text).toContain("not a person");
      expect(text).toMatch(/via cli — non-interactive/);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it('pages the answered gates: "Show more" loads the rest', async () => {
    const w = await watchedPage(s);
    try {
      // A smaller first page than the fixture holds, so the button has work to do.
      await w.page.route(
        (url) =>
          url.pathname === "/api/inbox" &&
          url.searchParams.get("answered") === "20" &&
          url.searchParams.get("offset") === null,
        (r) => r.continue({ url: `${s.base}/api/inbox?answered=4` }),
      );
      await open(w, "#/inbox", "Answered gates");
      await expect.poll(() => w.page.locator(".answered-row").count()).toBe(4);
      expect(await mainText(w)).toContain("Showing 4 of 9 answered gates.");
      await w.page
        .getByRole("button", { name: "Show more answered gates" })
        .click();
      await expect.poll(() => w.page.locator(".answered-row").count()).toBe(9);
      expect(await mainText(w)).toContain("Showing 9 of 9 answered gates.");
      await expect
        .poll(() =>
          w.page
            .getByRole("button", { name: "Show more answered gates" })
            .isHidden(),
        )
        .toBe(true);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("the evidence sheet is a sandboxed frame that runs no script and loads nothing from outside", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/inbox", "Open gates");
      const frames = w.page.locator("iframe.sheet-frame");
      expect(await frames.count()).toBe(1);
      const frame = frames.first();
      expect(await frame.getAttribute("sandbox")).toBe("");
      expect(await frame.getAttribute("src")).toBe(
        `/api/task/${t("proofWaiting")}/sheet`,
      );
      // The other two open gates say why they have no sheet.
      const text = await mainText(w);
      expect(text).toContain("no evidence sheet: this task has no proof plan");
      expect(text).toMatch(
        /no evidence sheet yet: this task has a proof plan, but nobody has approved it/,
      );
      await w.page.waitForTimeout(500);
      // An empty sandbox gives the sheet an opaque origin: the page cannot reach into it, and
      // no script of its own can run.
      expect(
        await w.page.evaluate(
          "document.querySelector('iframe.sheet-frame').contentDocument === null",
        ),
      ).toBe(true);
      const sheetFrame = w.page
        .frames()
        .find((f) => f.url().endsWith("/sheet"));
      expect(sheetFrame, "the sheet frame loaded").toBeTruthy();
      // The sheet is the whole evidence sheet, and it holds no script of its own.
      expect(await sheetFrame?.locator("h1").innerText()).toContain(
        `Evidence for task ${t("proofWaiting")}`,
      );
      expect(await sheetFrame?.evaluate("document.scripts.length")).toBe(0);
      // Nothing it holds reached another origin (every request of every frame is intercepted).
      await expectClean(w);
      // A script put into the sheet does not run: the frame is sandboxed without allow-scripts
      // and its policy says script-src 'none'. (The browser logs that refusal as a console
      // error, so this comes after the clean check.)
      const ran = await sheetFrame?.evaluate(
        "(() => { const s = document.createElement('script'); s.textContent = 'window.__ran = 1'; document.body.appendChild(s); return window.__ran; })()",
      );
      expect(ran, "a script added to the sheet frame").toBeUndefined();
    } finally {
      await w.context.close();
    }
  });

  it("the navigation says what its number counts, and the overview links to the inbox", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/", "Needs you");
      // The badge says what it counts, so a bare "3" beside a view's name is never on its own.
      await expect
        .poll(() => w.page.locator(".nav-count").textContent())
        .toBe("3 open gates");
      expect(await w.page.locator(".nav-count").getAttribute("title")).toBe(
        "3 open gates",
      );
      await w.page
        .getByRole("link", { name: /Open 3 gates in the inbox/ })
        .click();
      await w.page.getByRole("heading", { name: /^Open gates/ }).waitFor();
      expect(w.page.url()).toContain("#/inbox");
      expect(
        await w.page.locator('.nav-link[aria-current="page"]').innerText(),
      ).toContain("Inbox");
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });
});

describe("numbers", () => {
  /** The value shown for one number, by the key the view marks it with. */
  const value = (w: Watched, key: string) =>
    w.page.locator(`[data-number="${key}"] .stat-value`).first().innerText();

  it("shows the numbers of the fixture, each with its definition and a link to the tasks behind it", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/numbers", "Tasks that finished");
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
      expect(await w.page.locator(".stat-def").count()).toBeGreaterThanOrEqual(
        17,
      );
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("a value from the log that holds markup is shown as text, and nothing runs", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/numbers", "Permission denials");
      const text = await mainText(w);
      expect(text).toContain(MARKUP_SCRIPT);
      expect(await w.page.locator("main script").count()).toBe(0);
      expect(await w.page.locator("main img").count()).toBe(0);
      await w.page.waitForTimeout(300);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("a number links to exactly the tasks behind it", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/numbers", "Tasks that finished");
      const href = await w.page
        .locator('[data-number="completed"] .stat-value')
        .first()
        .getAttribute("href");
      expect(href).toMatch(/^#\/tasks\?ids=/);
      await w.page
        .locator('[data-number="completed"] .stat-value')
        .first()
        .click();
      await w.page
        .getByText("These are the 5 tasks behind one number or one pattern")
        .waitFor();
      await expect.poll(() => w.page.locator("tbody tr").count()).toBe(5);
      // The filter can be dropped again, and the whole list comes back.
      await w.page
        .getByRole("button", { name: "Show every task again" })
        .click();
      await expect.poll(() => w.page.locator("tbody tr").count()).toBe(12);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("the range, scope and split controls are reachable with the keyboard and change the numbers", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/numbers", "Tasks that finished");
      const reached = new Set<string>();
      for (let i = 0; i < 40 && reached.size < 3; i += 1) {
        await w.page.keyboard.press("Tab");
        const id = (await w.page.evaluate(
          "document.activeElement && document.activeElement.id",
        )) as string | null;
        if (id !== null && ["n-range", "n-factory", "n-split"].includes(id)) {
          reached.add(id);
          expect(
            await w.page.evaluate(
              "getComputedStyle(document.activeElement).outlineStyle",
            ),
          ).not.toBe("none");
        }
      }
      expect([...reached].sort()).toEqual(["n-factory", "n-range", "n-split"]);
      // Each control changes what is counted, and the address follows it.
      await w.page.selectOption("#n-split", "adapter");
      await w.page.getByRole("heading", { name: /Adapter: codex/ }).waitFor();
      expect(w.page.url()).toContain("split=adapter");
      await w.page.selectOption("#n-factory", f("docs"));
      await expect.poll(() => value(w, "completed")).toBe("2");
      expect(w.page.url()).toContain(`factory=${f("docs")}`);
      await w.page.selectOption("#n-range", "today");
      await w.page.getByText("No task finished in this range").waitFor();
      expect(w.page.url()).toContain("range=today");
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("a range in which nothing finished says so and shows no number as a zero", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/numbers?range=today", "No task finished in this range");
      const text = await mainText(w);
      expect(text).toContain("7 tasks finished in this scope in all");
      expect(await w.page.locator(".stat").count()).toBe(0);
      expect(await w.page.locator(".num-table").count()).toBe(0);
      // A dead end is no answer: the next wider range that has something is one click away.
      expect(text).toContain("7 tasks finished in it.");
      await w.page.locator('[data-key="range:7d"]').click();
      await w.page.getByText("Tasks that finished").first().waitFor();
      expect(w.page.url()).toContain("range=7d");
      await expect.poll(() => value(w, "completed")).toBe("5");
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("“all” says all time with the dates of the first and the last finish, never 1970", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/numbers?range=all", "Tasks that finished");
      const summary =
        (await w.page.locator(".view-head p").textContent()) ?? "";
      expect(summary).toContain(
        "all time · first finished 2026-03-02, last finished 2026-03-07",
      );
      expect(summary).not.toContain("1970");
      expect(await mainText(w)).not.toContain("1970-01-01");
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("refused requests are grouped by the class of the request, one line each, with the commands behind them", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/numbers?range=all", "Permission denials");
      const names = await w.page.locator(".denial-name").allTextContents();
      // The class of the command, not the command: one row for every `rm …`, one for every `echo …`.
      expect(names).toEqual(["echo", "rm"]);
      // One line per row, and no path of this machine in a label.
      const lines = (await w.page.evaluate(
        `[...document.querySelectorAll('.denial-name')].map((el) => Math.round(el.getBoundingClientRect().height))`,
      )) as number[];
      const oneLine = (await w.page.evaluate(
        "Math.round(parseFloat(getComputedStyle(document.querySelector('.denial-name')).lineHeight) || 0)",
      )) as number;
      for (const height of lines)
        expect(height).toBeLessThanOrEqual(oneLine + 2);
      for (const name of names) expect(name).not.toContain("/");
      // The row opens on the requests as they were asked.
      await w.page.locator('[data-key="denial:rm"]').click();
      const examples = await w.page
        .locator(".denial-examples[open] li")
        .allTextContents();
      expect(examples).toEqual(["rm -rf build && npm run build"]);
      expect(examples.length).toBeLessThanOrEqual(3);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("a factory whose state cannot be read says why, instead of showing an empty range", async () => {
    const w = await watchedPage(s);
    try {
      // The fixture's stores are all readable, so the answer of the route is replaced with the
      // one a factory of a newer schema gets. The page must say it, as text.
      await w.page.route(
        (url) => url.pathname === "/api/numbers",
        (r) =>
          r.fulfill({
            status: 200,
            contentType: "application/json; charset=utf-8",
            body: JSON.stringify({
              now: "2026-03-08T15:00:00.000Z",
              range: {
                kind: "7d",
                label: "7 days",
                from: "2026-03-02T00:00:00.000Z",
                to: "2026-03-08T15:00:00.000Z",
              },
              split: "none",
              factories: [{ id: f("docs"), name: "docs-site" }],
              factory: f("docs"),
              unreadable: {
                kind: "schema",
                message:
                  "the state of docs-site is schema 99, newer than this runtime",
              },
              tasks: 0,
              finishedEver: 0,
              groups: [],
              denials: [],
              definitions: {},
            }),
          }),
      );
      await open(
        w,
        `#/numbers?factory=${f("docs")}`,
        "the state of this factory cannot be read",
      );
      const text = await mainText(w);
      expect(text).toContain("newer than this runtime");
      // No number is shown at all: not one zero.
      expect(await w.page.locator(".stat").count()).toBe(0);
      // The scope control is still there, so another factory can be chosen.
      expect(await w.page.locator("#n-factory").count()).toBe(1);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("the navigation reaches it and marks it as the page shown", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/", "Needs you");
      await w.page.getByRole("link", { name: "Numbers" }).click();
      await w.page.getByRole("heading", { name: "Numbers" }).first().waitFor();
      expect(w.page.url()).toContain("#/numbers");
      expect(
        await w.page.locator('.nav-link[aria-current="page"]').innerText(),
      ).toContain("Numbers");
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });
});

describe("measure", () => {
  it("shows the fixture’s scorers: the validated one, the unvalidated one, their rates and their verdicts", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/measure", "Scorers");
      const text = await mainText(w);
      expect(text).toContain("Docs quality");
      expect(text).toContain("Clarity");
      // The validated scorer says what validated it; the other says what is missing.
      expect(text).toContain("agreement 100% on n=1 meets the thresholds");
      expect(text).toContain("no agreement record");
      expect(text).toContain("ofs score agreement");
      expect(
        await w.page
          .locator('[data-scorer$="/docs-quality"] .tag')
          .first()
          .innerText(),
      ).toBe("validated");
      expect(
        await w.page
          .locator('[data-scorer$="/clarity"] .tag-warn')
          .first()
          .innerText(),
      ).toBe("unvalidated");
      // The pass rate with the verdicts behind it, and the verdicts themselves with their reasons.
      expect(
        await w.page.locator('[data-rate="docs-quality"]').innerText(),
      ).toBe("100%");
      expect(text).toContain("over 2 verdicts");
      expect(text).toContain("The change is correct and the check proves it.");
      expect(text).toContain("worker implementer");
      // Every score of a scorer that is not validated carries "unvalidated" beside it.
      const clarityTags = await w.page
        .locator('[data-scorer$="/clarity"] .verdict .tag')
        .allInnerTexts();
      expect(clarityTags.length).toBeGreaterThanOrEqual(2);
      expect(clarityTags.every((t) => t === "unvalidated")).toBe(true);
      // Each verdict links to the task behind it.
      expect(
        await w.page
          .locator(`[data-scorer$="/clarity"] a[href="#/task/${t("proof")}"]`)
          .count(),
      ).toBe(1);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("shows the run as configurations by task, with a cell that did not run and a cost nobody reported", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/measure", "Benchmarks");
      const text = await mainText(w);
      expect(text).toContain("Smoke");
      expect(text).toContain("worker implementer");
      for (const name of ["careful", "thrifty", "fast", "hello", "greeting"])
        expect(text).toContain(name);
      // The configuration table: the pass rates and the costs as the report sums them.
      const configurations = await w.page
        .locator('[data-bench="configurations"] tbody tr')
        .allInnerTexts();
      expect(configurations[0]).toContain("2/2 (100%)");
      expect(configurations[0]).toContain("$0.0391");
      expect(configurations[1]).toContain("1/2 (50%)");
      expect(configurations[2]).toContain("not reported");
      // Six cells, one per configuration and task; the refused one says it did not run, with why.
      expect(
        await w.page.locator('[data-bench="cells"] tbody td').count(),
      ).toBe(6);
      const refused = w.page
        .locator('[data-bench="cells"] tbody tr')
        .nth(2)
        .locator("td")
        .nth(1);
      expect(await refused.innerText()).toContain("not run");
      expect(await refused.innerText()).toContain("model_not_found");
      // The judge's verdicts and its cost stand apart from the configurations'.
      const judge = await w.page.locator('[data-bench="judge"]').innerText();
      expect(judge).toContain("5 verdicts");
      expect(judge).toContain("$0.0210");
      expect(judge).toContain("5 judge turns that reported one");
      expect(judge).toMatch(/never counted in it/);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("draws the chart as SVG, leaves an unreported cost out of it, and says the same in a table", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/measure", "Cost against pass rate");
      // One point per configuration that reported a cost: the third is not drawn at zero.
      expect(await w.page.locator(".chart-svg").count()).toBe(1);
      expect(await w.page.locator(".chart-point").count()).toBe(2);
      expect(
        await w.page.locator('.chart-point[data-point="fast"]').count(),
      ).toBe(0);
      expect(
        await w.page.locator('[data-chart="omitted"]').innerText(),
      ).toContain("cost not reported");
      expect(
        await w.page.locator('[data-chart="omitted"]').innerText(),
      ).toContain("fast");
      // The drawing is never the only way to read it.
      const table = await w.page.locator('[data-chart="table"]').innerText();
      expect(table).toContain("$0.0391");
      expect(table).toContain("$0.0135");
      expect(table).toContain("not reported");
      expect(table).toContain("100%");
      expect(table).toContain("50%");
      // Nothing in the drawing points anywhere.
      expect(
        await w.page
          .locator(".chart-svg [href], .chart-svg a, .chart-svg image")
          .count(),
      ).toBe(0);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("a value from a run file that holds markup is shown as text, and nothing runs or loads", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/measure", "Benchmarks");
      const text = await mainText(w);
      expect(text).toContain(MARKUP_SCRIPT);
      expect(await w.page.locator("main script").count()).toBe(0);
      expect(await w.page.locator("main img").count()).toBe(0);
      await w.page.waitForTimeout(300);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("a run is reached and opened with the keyboard only, and the navigation marks the view", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/", "Needs you");
      await w.page.getByRole("link", { name: "Measure" }).click();
      await w.page.getByRole("heading", { name: "Measure" }).first().waitFor();
      expect(w.page.url()).toContain("#/measure");
      expect(
        await w.page.locator('.nav-link[aria-current="page"]').innerText(),
      ).toContain("Measure");
      let found = false;
      for (let i = 0; i < 80 && !found; i += 1) {
        await w.page.keyboard.press("Tab");
        found = (await w.page.evaluate(
          "(() => { const a = document.activeElement; return !!a && a.classList.contains('run-link'); })()",
        )) as boolean;
      }
      expect(found, "a run of the list is reachable with Tab").toBe(true);
      expect(
        await w.page.evaluate(
          "getComputedStyle(document.activeElement).outlineStyle",
        ),
      ).not.toBe("none");
      await w.page.keyboard.press("Enter");
      await expect.poll(() => w.page.url()).toContain("#/measure?run=b-");
      await w.page.locator('[data-bench="cells"]').waitFor();
      // The row is marked when the run's view has been drawn, which is after the cells appear.
      await expect
        .poll(() => w.page.locator(".run-row.is-shown").count())
        .toBe(1);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });
});

describe("improve", () => {
  const im = () => s.manifest.improve;

  it("shows the patterns of one factory, candidates first, with the thresholds and the command that proposes a change", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, `#/improve?factory=${f("docs")}`, "Candidates");
      const text = await mainText(w);
      // The thresholds in force, and the sentence that says what a candidate is.
      expect(text).toContain(
        "A pattern is a candidate with at least 3 signals from 2 different tasks (x-ofs.improve).",
      );
      expect(text).toContain("8 signals counted");
      expect(text).toContain(
        "3 signals used by a merged or dismissed proposal",
      );
      // Every candidate stands before the patterns under the thresholds.
      const order = (id: string) => text.indexOf(id);
      expect(order(im().patterns.rollup)).toBeGreaterThanOrEqual(0);
      expect(order(im().patterns.rollup)).toBeLessThan(
        order(im().patterns.underThreshold),
      );
      expect(
        await w.page.locator(".improve-pattern.is-candidate").count(),
      ).toBe(3);
      expect(await w.page.locator(".improve-pattern").count()).toBe(4);
      // What each pattern is: its label, its counts, the roll-up with its largest members.
      expect(text).toContain("there is no stage rewrite");
      expect(text).toContain("visit limit reached");
      expect(text).toContain("roll-up of 2 patterns");
      expect(text).toContain("5 signals");
      expect(text).toContain("4 tasks");
      // A candidate with no open proposal carries the exact command and says who may run it.
      expect(text).toContain(
        `ofs improve --pattern ${im().patterns.candidate} --factory docs-site`,
      );
      expect(text).toContain(
        "Only a person starts a proposal, in their own terminal, and it runs one agent session.",
      );
      // The pattern a proposal is open on says so instead.
      expect(text).toContain(`open proposal ${im().proposals.open}`);
      expect(text).not.toContain(
        `ofs improve --pattern ${im().patterns.proposed} --factory`,
      );
      // Each pattern links to exactly the tasks behind it.
      const href = await w.page
        .locator(
          `.improve-pattern[data-pattern="${im().patterns.candidate}"] a`,
        )
        .first()
        .getAttribute("href");
      expect(href).toMatch(/^#\/tasks\?ids=t-/);
      await w.page
        .locator(
          `.improve-pattern[data-pattern="${im().patterns.candidate}"] a`,
        )
        .first()
        .click();
      await w.page
        .getByText("These are the 3 tasks behind one number or one pattern")
        .waitFor();
      await expect.poll(() => w.page.locator("tbody tr").count()).toBe(3);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("lists the proposals newest first and opens one: its changes, the events behind them, the diff, the bench and the dismiss command", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, `#/improve?factory=${f("docs")}`, "Proposals");
      let text = await mainText(w);
      expect(await w.page.locator(".improve-proposal").count()).toBe(3);
      expect(text.indexOf(im().proposals.open)).toBeLessThan(
        text.indexOf(im().proposals.dismissed),
      );
      expect(text).toContain("$0.0463");
      expect(text).toContain("not reported");
      expect(text).toContain(`branch ofs/improve-${im().proposals.open}`);
      expect(text).toContain("proposal.patch");
      for (const state of ["open", "refused", "dismissed"])
        expect(
          await w.page.locator(`.improve-proposal.is-${state}`).count(),
          state,
        ).toBe(1);
      // Open it: its changes, with the pattern and the events behind each.
      await w.page
        .locator(`[data-key="proposal:${im().proposals.open}"]`)
        .click();
      await w.page.locator("#improve-proposal").waitFor();
      const panel =
        (await w.page.locator("#improve-proposal").textContent()) ?? "";
      expect(panel).toContain("factory.yaml");
      expect(panel).toContain("workers/reviewer/worker.md");
      expect(panel).toContain("expected to prevent:");
      expect(panel).toContain(im().patterns.proposed);
      // Each change names the pattern and the events behind it, and each event id links to the
      // task's timeline at that event.
      expect(
        await w.page.locator("#improve-proposal .improve-change").count(),
      ).toBe(2);
      const events = w.page
        .locator("#improve-proposal .improve-change")
        .first()
        .locator(".improve-events a");
      expect(await events.count()).toBe(3);
      expect(await events.first().getAttribute("href")).toMatch(
        /^#\/task\/t-[a-z0-9]+\/e-e-[a-z0-9]+$/,
      );
      // The record holds no diff, so the command to read it is there instead — and never run here.
      expect(panel).toMatch(/git diff [0-9a-f]{40}\.\.\.ofs\/improve-/);
      // The exact bench commands, and the command that dismisses it, each with a copy button.
      expect(panel).toContain("ofs bench smoke --factory ");
      expect(panel).toContain(
        `ofs improve dismiss ${im().proposals.open} --factory docs-site`,
      );
      expect(panel).toContain(
        "Only a person dismisses a proposal, in their own terminal.",
      );
      expect(w.page.url()).toContain(`proposal=${im().proposals.open}`);
      // A refused proposal shows the reasons the runtime gave and nothing it kept.
      await w.page
        .locator(`[data-key="proposal:${im().proposals.refused}"]`)
        .click();
      await w.page.getByText("Why the runtime refused it").waitFor();
      text = (await w.page.locator("#improve-proposal").textContent()) ?? "";
      expect(text).toContain("a proposal may only lower it");
      expect(text).toContain("may not change a scorer");
      expect(text).toContain("Nothing was kept");
      expect(text).toContain("There is no diff to read");
      expect(text).not.toContain("ofs improve dismiss");
      expect(text).not.toContain("git diff");
      // The open proposal is in the address, so it can be linked to: it opens on a fresh load.
      await open(
        w,
        `#/improve?factory=${f("docs")}&proposal=${im().proposals.open}`,
        `Proposal ${im().proposals.open}`,
      );
      await w.page.locator("#improve-proposal").waitFor();
      expect(
        (await w.page.locator("#improve-proposal").textContent()) ?? "",
      ).toContain("workers/reviewer/worker.md");
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("a record text that holds markup is shown as text, and nothing runs or loads", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, `#/improve?factory=${f("docs")}`, "Proposals");
      expect(await mainText(w)).toContain(MARKUP_SCRIPT);
      await w.page
        .locator(`[data-key="proposal:${im().proposals.open}"]`)
        .click();
      await w.page.locator("#improve-proposal").waitFor();
      expect(
        (await w.page.locator("#improve-proposal").textContent()) ?? "",
      ).toContain(MARKUP_SCRIPT);
      expect(await w.page.locator("main script").count()).toBe(0);
      expect(await w.page.locator("main img").count()).toBe(0);
      await w.page.waitForTimeout(300);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("reaches and copies the propose and the dismiss command with the keyboard only", async () => {
    const w = await watchedPage(s, { clipboard: true });
    try {
      await open(w, `#/improve?factory=${f("docs")}`, "Candidates");
      let found = false;
      for (let i = 0; i < 80 && !found; i += 1) {
        await w.page.keyboard.press("Tab");
        found = (await w.page.evaluate(
          "(() => { const a = document.activeElement; return !!a && a.tagName === 'BUTTON' && /Copy/.test(a.textContent || '') && !!a.closest('.improve-pattern'); })()",
        )) as boolean;
      }
      expect(found, "a Copy button of a candidate is reachable with Tab").toBe(
        true,
      );
      expect(
        await w.page.evaluate(
          "getComputedStyle(document.activeElement).outlineStyle",
        ),
      ).not.toBe("none");
      await w.page.keyboard.press("Enter");
      expect(await w.page.evaluate("navigator.clipboard.readText()")).toBe(
        `ofs improve --pattern ${im().patterns.rollup} --factory docs-site`,
      );
      // And the dismiss command of the open proposal, reached the same way.
      await w.page
        .locator(`[data-key="proposal:${im().proposals.open}"]`)
        .click();
      await w.page.locator("#improve-proposal").waitFor();
      found = false;
      for (let i = 0; i < 120 && !found; i += 1) {
        await w.page.keyboard.press("Tab");
        found = (await w.page.evaluate(
          "(() => { const a = document.activeElement; return !!a && a.tagName === 'BUTTON' && /^Copy: ofs improve dismiss/.test(a.getAttribute('aria-label') || ''); })()",
        )) as boolean;
      }
      expect(
        found,
        "the Copy button of the dismiss command is reachable with Tab",
      ).toBe(true);
      await w.page.keyboard.press("Enter");
      expect(await w.page.evaluate("navigator.clipboard.readText()")).toBe(
        `ofs improve dismiss ${im().proposals.open} --factory docs-site`,
      );
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("a factory with no signal says so and what to do next; the factory control moves between them", async () => {
    const w = await watchedPage(s);
    try {
      await open(
        w,
        `#/improve?factory=${f("release")}`,
        "No signal in this factory yet",
      );
      const text = await mainText(w);
      expect(text).toContain("ofs improve --report --factory release-train");
      expect(text).toContain("at least 3 signals from 2 different tasks");
      expect(await w.page.locator(".improve-pattern").count()).toBe(0);
      expect(text).toContain(
        "Nobody has started a proposal in this factory yet",
      );
      // The factory control is still there, and moves to one that has signals.
      await w.page.selectOption("#improve-factory", f("docs"));
      await w.page.getByText("Candidates").first().waitFor();
      await expect.poll(() => w.page.url()).toContain(`factory=${f("docs")}`);
      await expect
        .poll(() => w.page.locator(".improve-pattern").count())
        .toBe(4);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("the navigation reaches it and marks it as the page shown", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/", "Needs you");
      await w.page.getByRole("link", { name: "Improve" }).click();
      await w.page.getByRole("heading", { name: "Improve" }).first().waitFor();
      expect(w.page.url()).toContain("#/improve");
      expect(
        await w.page.locator('.nav-link[aria-current="page"]').innerText(),
      ).toContain("Improve");
      // The navigation goes to the first registered factory, as the Map link does.
      await expect
        .poll(() => w.page.locator("#improve-factory").inputValue())
        .toBe(f("storefront"));
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });
});

describe("keyboard", () => {
  it("reaches and copies an answer command of the inbox with the keyboard only", async () => {
    const w = await watchedPage(s, { clipboard: true });
    try {
      await open(w, "#/inbox", "Open gates");
      let found = false;
      for (let i = 0; i < 80 && !found; i += 1) {
        await w.page.keyboard.press("Tab");
        found = (await w.page.evaluate(
          "(() => { const a = document.activeElement; return !!a && a.tagName === 'BUTTON' && /Copy/.test(a.textContent || '') && !!a.closest('.inbox-card'); })()",
        )) as boolean;
      }
      expect(found, "a Copy button of an open gate is reachable with Tab").toBe(
        true,
      );
      expect(
        await w.page.evaluate(
          "getComputedStyle(document.activeElement).outlineStyle",
        ),
      ).not.toBe("none");
      await w.page.keyboard.press("Enter");
      const copied = (await w.page.evaluate(
        "navigator.clipboard.readText()",
      )) as string;
      expect(copied).toBe(`ofs answer ${g("waitingShip")} approve`);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("reaches and copies a gate answer command with the keyboard only", async () => {
    const w = await watchedPage(s, { clipboard: true });
    try {
      await open(w, "#/", "Needs you");
      let found = false;
      for (let i = 0; i < 60 && !found; i += 1) {
        await w.page.keyboard.press("Tab");
        found = (await w.page.evaluate(
          "(() => { const a = document.activeElement; return !!a && a.tagName === 'BUTTON' && /Copy/.test(a.textContent || '') && !!a.closest('.gate-card'); })()",
        )) as boolean;
      }
      expect(found, "a Copy button of a gate is reachable with Tab").toBe(true);
      // Its focus is visible.
      expect(
        await w.page.evaluate(
          "getComputedStyle(document.activeElement).outlineStyle",
        ),
      ).not.toBe("none");
      await w.page.keyboard.press("Enter");
      const copied = (await w.page.evaluate(
        "navigator.clipboard.readText()",
      )) as string;
      expect(copied).toBe(`ofs answer ${g("waitingShip")} approve`);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it("the first Tab reaches the skip link, which moves focus to the main content", async () => {
    const w = await watchedPage(s);
    try {
      await open(w, "#/tasks", "Translate the footer");
      await w.page.keyboard.press("Tab");
      expect(
        await w.page.evaluate(
          "document.activeElement && document.activeElement.textContent",
        ),
      ).toMatch(/Skip/i);
      await w.page.keyboard.press("Enter");
      expect(
        await w.page.evaluate(
          "document.activeElement && document.activeElement.id",
        ),
      ).toBe("main");
    } finally {
      await w.context.close();
    }
  });
});

describe("accessibility and screenshots", () => {
  const axeSource = readFileSync(
    createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
    "utf8",
  );

  for (const scheme of ["light", "dark"] as const) {
    it(`axe finds no serious or critical violation on any view (${scheme}); screenshots`, async () => {
      // axe is injected, so this context bypasses the page's CSP; the other tests keep it strict.
      const context = await s.browser.newContext({
        viewport: { width: 1360, height: 900 },
        colorScheme: scheme,
        timezoneId: "UTC",
        locale: "en-US",
        bypassCSP: true,
      });
      const page = await context.newPage();
      mkdirSync(SHOTS, { recursive: true });
      const docs = process.env.OFS_UI_DOCS_SCREENSHOTS === "1";
      if (docs) mkdirSync(DOC_SHOTS, { recursive: true });
      try {
        const problems: string[] = [];
        for (const view of VIEWS) {
          await page.goto(`${s.base}/${view.route()}`);
          await page.getByText(view.ready).first().waitFor();
          await view.settle?.(page);
          await page.waitForTimeout(250);
          await page.addScriptTag({ content: axeSource });
          const result = (await page.evaluate(
            "axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }).then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' ' + (n.failureSummary || '').split('\\n').slice(0, 2).join(' ')) })))",
          )) as { id: string; impact: string; nodes: string[] }[];
          for (const v of result)
            if (v.impact === "serious" || v.impact === "critical")
              problems.push(
                `${view.name}: ${v.id} (${v.impact}) ${v.nodes.join(" | ")}`,
              );
          // Off-screen timeline groups skip rendering (content-visibility: auto); a full-page capture would show them blank.
          await page.addStyleTag({
            content: ".group { content-visibility: visible; }",
          });
          await page.screenshot({
            path: join(SHOTS, `${view.name}-${scheme}.png`),
            fullPage: true,
          });
          if (docs)
            await page.screenshot({
              path: join(DOC_SHOTS, `${view.name}-${scheme}.png`),
            });
        }
        expect(problems).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }

  it("a narrow window (1024 px and 760 px) keeps every view usable: no horizontal page scroll", async () => {
    const w = await watchedPage(s);
    try {
      for (const width of [1024, 760]) {
        await w.page.setViewportSize({ width, height: 800 });
        for (const view of VIEWS) {
          await open(w, view.route(), view.ready);
          const overflow = (await w.page.evaluate(
            "document.documentElement.scrollWidth - document.documentElement.clientWidth",
          )) as number;
          expect(overflow, `${view.name} at ${width}px`).toBeLessThanOrEqual(1);
        }
      }
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });
});

describe("live", () => {
  it("an event appended while the page is open appears within 2 s, without a reload", async () => {
    const w = await watchedPage(s);
    try {
      const taskId = t("queued");
      await open(w, `#/task/${taskId}`, "Task created");
      await w.page.getByText("event feed: live", { exact: true }).waitFor();
      await w.page.evaluate("window.__marker = 1");
      const entry = s.home.factories().find((f) => f.name === "storefront");
      if (!entry) throw new Error("storefront");
      const writer = Store.open(
        { name: entry.name, root: entry.path },
        { env: s.env },
      );
      const start = Date.now();
      try {
        writer.append(
          taskId,
          [
            {
              type: "deploy.announced",
              payload: { note: "appended while the page was open" },
            } as never,
          ],
          { runId: rootRunId(taskId) },
        );
      } finally {
        writer.close();
      }
      await w.page
        .getByText("appended while the page was open")
        .first()
        .waitFor({ timeout: 5000 });
      const ms = Date.now() - start;
      console.log(`live append shown after ${ms} ms`);
      expect(ms).toBeLessThan(2000);
      expect(await w.page.evaluate("window.__marker")).toBe(1);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });

  it('says "not live since" when the stream stops, and retries', async () => {
    const home = new ReadHome({ env: s.env, now: () => FIXTURE_NOW });
    const server = await startUiServer({
      home,
      port: 0,
      webRoot: WEB_ROOT,
      now: () => FIXTURE_NOW,
      offsetMinutes: () => 0,
    });
    let again: Awaited<ReturnType<typeof startUiServer>> | undefined;
    const context = await s.browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${server.port}/#/`);
      await page.getByText("event feed: live", { exact: true }).waitFor();
      await server.close();
      await page
        .getByText(/not live since \d\d:\d\d:\d\d · retrying/)
        .waitFor({ timeout: 10_000 });
      // A server back on the same port: the page reconnects by itself.
      again = await startUiServer({
        home,
        port: server.port,
        webRoot: WEB_ROOT,
        now: () => FIXTURE_NOW,
        offsetMinutes: () => 0,
      });
      await page
        .getByText("event feed: live", { exact: true })
        .waitFor({ timeout: 10_000 });
    } finally {
      await context.close();
      await again?.close();
      home.close();
    }
  });
});

describe("an empty home", () => {
  it("says how to begin, with the commands", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ofs-ui-browser-empty-"));
    const home = new ReadHome({
      env: { ...process.env, OFS_HOME: join(dir, "home") },
    });
    const server = await startUiServer({ home, port: 0, webRoot: WEB_ROOT });
    const context = await s.browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${server.port}/#/`);
      await page.getByText("ofs register").first().waitFor();
      const text = (await page.locator("main").textContent()) ?? "";
      expect(text).toContain("ofs register");
      expect(text).toContain("ofs run");
      await page.goto(`http://127.0.0.1:${server.port}/#/tasks`);
      await page.getByText("ofs run").first().waitFor();
      await page.goto(`http://127.0.0.1:${server.port}/#/inbox`);
      await page.getByText("No gate has ever opened on this machine").waitFor();
      // Nothing has been measured: the view says what to do, with both commands.
      await page.goto(`http://127.0.0.1:${server.port}/#/measure`);
      await page.getByText("Nothing has been measured yet").waitFor();
      const measure = (await page.locator("main").textContent()) ?? "";
      expect(measure).toContain("ofs score <task>");
      expect(measure).toContain("ofs bench <suite>");
    } finally {
      await context.close();
      await server.close();
      home.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("load times and the large case in the browser", () => {
  it("first view of the fixture home", async () => {
    const context = await s.browser.newContext({
      viewport: { width: 1360, height: 900 },
    });
    try {
      const page = await context.newPage();
      const start = Date.now();
      await page.goto(`${s.base}/#/`);
      await page.getByText("Ship this change to the storefront?").waitFor();
      const ms = Date.now() - start;
      console.log(`browser: fixture overview shown in ${ms} ms`);
      expect(ms).toBeLessThan(1000);
    } finally {
      await context.close();
    }
  });

  it("a factory with 500 tasks and a task with 5,000 events stay responsive", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ofs-ui-browser-large-"));
    const manifest = await makeFixtureHome(join(dir, "fx"), { large: true });
    const home = new ReadHome({
      env: { ...process.env, OFS_HOME: manifest.home },
      now: () => FIXTURE_NOW,
    });
    const server = await startUiServer({
      home,
      port: 0,
      webRoot: WEB_ROOT,
      now: () => FIXTURE_NOW,
      offsetMinutes: () => 0,
    });
    const context = await s.browser.newContext({
      viewport: { width: 1360, height: 900 },
    });
    const base = `http://127.0.0.1:${server.port}`;
    try {
      const page = await context.newPage();
      // Task list: the first rows show at once, more load as the list scrolls.
      let start = Date.now();
      await page.goto(`${base}/#/tasks`);
      await page.locator("tbody tr").first().waitFor();
      const listMs = Date.now() - start;
      const firstRows = await page.locator("tbody tr").count();
      await page.locator("tbody tr").last().scrollIntoViewIfNeeded();
      await expect
        .poll(() => page.locator("tbody tr").count())
        .toBeGreaterThan(firstRows);
      // The long task: the first events show at once, the rest render in chunks.
      const big = manifest.large?.bigTask as string;
      start = Date.now();
      await page.goto(`${base}/#/task/${big}`);
      await page.locator(".ev").first().waitFor();
      const firstEventMs = Date.now() - start;
      await expect
        .poll(() => page.locator(".ev").count(), { timeout: 20_000 })
        .toBeGreaterThanOrEqual(5000);
      const allMs = Date.now() - start;
      const nodes = (await page.evaluate(
        'document.getElementsByTagName("*").length',
      )) as number;
      // A filter chip still answers quickly with 5,000 events on the page.
      const chip = page.locator('button[data-kind="permission"]');
      start = Date.now();
      await chip.click();
      await expect.poll(() => chip.getAttribute("aria-pressed")).toBe("false");
      const chipMs = Date.now() - start;
      console.log(
        `browser large: task list first rows ${listMs} ms (${firstRows} rows, more on scroll); ` +
          `5,000-event task first event ${firstEventMs} ms, all rendered ${allMs} ms, ${nodes} DOM elements; filter chip ${chipMs} ms`,
      );
      expect(listMs).toBeLessThan(2000);
      expect(firstRows).toBeLessThan(512);
      expect(firstEventMs).toBeLessThan(2000);
      expect(chipMs).toBeLessThan(1000);
    } finally {
      await context.close();
      await server.close();
      home.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
