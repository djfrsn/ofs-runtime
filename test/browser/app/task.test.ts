/**
 * One task's page over the fixture home: markup in a reply shown as text, a
 * kickback and the answers of a non-interactive operator, a retry, a cancel, a denied permission
 * and a failed check; a turn in flight with and without a runtime process; scores that say
 * whether they are validated, events of an unknown type and a newer schema, a deep link to one
 * event; each stage visit with who ran it, its checks and its cost, linked into the timeline; what
 * Duration measures, what a cost gap is, and that a check with no output says so; and the
 * documents attached to the task, shown in a frame that cannot reach the page and whose script
 * never runs.
 */
import type { Locator, Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MARKUP_IMAGE,
  MARKUP_SCRIPT,
  MOCK_DOCUMENT_NAME,
} from "../../../src/ui/fixture/make-fixture-home.js";
import { watchedPage, type Setup } from "../helpers.js";
import { expectClean, mainText, setupApp } from "./support.js";
import {
  gateId,
  onPage,
  openTask,
  taskId,
  textOf,
  whileRuntimeRuns,
} from "./support-tasks.js";

let s: Setup;
const t = (name: string) => taskId(s, name);
const g = (name: string) => gateId(s, name);

beforeAll(async () => {
  s = await setupApp();
}, 120_000);
afterAll(async () => {
  await s?.close();
});

/** Who gave a recorded answer: the badge says "person" or "not a person". */
const whoBadges = (page: Page, person: boolean) =>
  page.locator(`[data-slot="who-badge"][data-person="${String(person)}"]`);

/** Waits until the view holds this text: the timeline is drawn a chunk at a time. */
const drawn = (page: Page, text: string | RegExp) =>
  page.locator("main").filter({ hasText: text }).waitFor();

/** Waits until at least `count` elements are on the page, off-screen ones included. */
const present = (elements: Locator, count: number) =>
  elements.nth(count - 1).waitFor({ state: "attached" });

/** The rows of the stage summary, one per stage visit. */
const visits = (page: Page) =>
  page
    .getByRole("region", { name: /^Stages/ })
    .locator('[data-slot="visit-row"]');

/** The tag after an event's title ("validated", "unvalidated"), found by the title's text. */
const tagOf = (page: Page, title: string) =>
  page
    .getByRole("listitem", { name: /^score\.recorded at / })
    .filter({ hasText: title })
    .locator('[data-slot="event-tag"]')
    .first()
    .textContent();

describe("views show the fixture", () => {
  it("task at a gate: markup in a reply is shown as text, nothing runs and nothing loads", async () => {
    await onPage(s, async (w) => {
      await openTask(s, w, t("waiting"), "Gate ship opened");
      const text = await mainText(w);
      expect(text).toContain(MARKUP_SCRIPT);
      expect(text).toContain(MARKUP_IMAGE);
      expect(text).toContain(`ofs answer ${g("waitingShip")} reject`);
      // Unfold the reply in place: still text.
      const show = w.page.getByRole("button", { name: /Show reply/ }).last();
      await show.click();
      expect(await show.getAttribute("aria-expanded")).toBe("true");
      await w.page.getByText("is escaped before it is shown").last().waitFor();
      expect(await mainText(w)).toContain(MARKUP_SCRIPT);
      expect(await w.page.locator("img").count()).toBe(0);
      expect(await w.page.locator("main script").count()).toBe(0);
    });
  });

  it("kickback, a gate answer by a non-interactive operator, retry, cancel, denied permission, failed check", async () => {
    await onPage(s, async (w) => {
      await openTask(s, w, t("kickback"), "Kickback");
      await drawn(
        w.page,
        "The estimate must use the warehouse zone, not the browser locale.",
      );
      await present(w.page.locator('[data-flag="kickback"]'), 1);
      await present(whoBadges(w.page, false), 2);
      let text = await mainText(w);
      expect(await w.page.locator('[data-flag="kickback"]').count()).toBe(1);
      expect(text).toContain("Kickback");
      expect(text).toContain(
        "The estimate must use the warehouse zone, not the browser locale.",
      );
      expect(text).toContain("not a person");
      // The fixture's answers come from a non-interactive operator: never labelled a person.
      expect(await whoBadges(w.page, true).count()).toBe(0);
      expect(await whoBadges(w.page, false).count()).toBeGreaterThanOrEqual(2);
      await openTask(
        s,
        w,
        t("retried"),
        "The rounding helper is fixed upstream",
      );
      await drawn(w.page, "The rounding helper is fixed upstream; try again.");
      text = await mainText(w);
      expect(text).toContain(
        "The rounding helper is fixed upstream; try again.",
      );
      await openTask(s, w, t("cancelled"), "Superseded by");
      await drawn(w.page, "Superseded by the image pipeline work.");
      expect(await mainText(w)).toContain(
        "Superseded by the image pipeline work.",
      );
      await openTask(s, w, t("failed"), "gave up after");
      await drawn(w.page, /denied/i);
      await drawn(w.page, "rm -rf build && npm run build");
      await drawn(w.page, /Check change-file failed/);
      await present(w.page.locator('[data-flag="bad"]'), 2);
      text = await mainText(w);
      expect(text).toMatch(/denied/i);
      expect(text).toContain("rm -rf build && npm run build");
      expect(text).toMatch(/Check change-file failed/);
      // Both are marked on the rail as something that went wrong, and said in words.
      expect(
        await w.page.locator('[data-flag="bad"]').count(),
      ).toBeGreaterThanOrEqual(2);
    });
  });

  it('a turn in flight: the timeline says it was started and nothing runs it, and "running" while a runtime process is alive', async () => {
    await onPage(s, async (w) => {
      // The fixture's running task died mid-turn: its implement turn was announced, never answered.
      await openTask(s, w, t("running"), "Agent turn asked");
      await w.page.getByText(/no runtime process is running it now/).waitFor();
      let text = await mainText(w);
      expect(text).toMatch(
        /Turn started 2026-03-08 11:\d\d:\d\d \([^)]+ ago\); no runtime process is running it now/,
      );
      expect(text).toContain("stage implement · attempt 1 · implementer");
      expect(text).not.toContain("Turn running");
      // The same log while an `ofs start` process holds the lock: the turn is running.
      await whileRuntimeRuns(s, async () => {
        await w.page.reload();
        await w.page
          .getByText(/Turn running since/)
          .waitFor({ timeout: 10_000 });
        text = await mainText(w);
        expect(text).toMatch(
          /Turn running since 2026-03-08 11:\d\d:\d\d \([^)]+ ago\)/,
        );
        expect(text).not.toContain("no runtime process is running it now");
      });
      // A task whose turns were all answered shows no note at all.
      await openTask(s, w, t("completed"), "Task completed");
      expect(await mainText(w)).not.toMatch(/Turn (running|started) /);
    });
  });

  it("scores say validated or unvalidated; proof and review events; an unknown type and a newer schema show as stored", async () => {
    await onPage(s, async (w) => {
      await openTask(s, w, t("proofSecond"), "Score Clarity");
      let text = await mainText(w);
      expect(await tagOf(w.page, "Score Docs quality: solid")).toBe(
        "validated",
      );
      expect(await tagOf(w.page, "Score Clarity: clear")).toBe("unvalidated");
      expect(text).toMatch(/proof plan/i);
      expect(text).toMatch(/codex/);
      await openTask(s, w, t("completed"), "Unknown event type");
      // Runtime steps are hidden by default; "Other" is shown.
      expect(
        await w.page
          .getByRole("button", { name: /^Runtime steps/ })
          .getAttribute("aria-pressed"),
      ).toBe("false");
      expect(
        await w.page
          .getByRole("button", { name: /^Other/ })
          .getAttribute("aria-pressed"),
      ).toBe("true");
      text = await mainText(w);
      expect(text).toContain("Unknown event type deploy.announced");
      expect(text).toContain("Event stage.ended of schema version 2");
      expect(text).toContain("staging");
      // A deep link to one event marks it and scrolls it into the window.
      const id = s.manifest.injected.newerSchema;
      await w.page.goto(`${s.base}/#/task/${t("completed")}/e-${id}`);
      const row = w.page.locator(`[id="e-${id}"][data-target="true"]`);
      await row.waitFor();
      expect(await row.textContent()).toContain("linked event");
      await expect
        .poll(async () => {
          const box = await row.boundingBox();
          return box !== null && box.y >= 0 && box.y < 900;
        })
        .toBe(true);
    });
  });
});

describe("what the page says in words", () => {
  it("a task page lists each stage visit with who ran it, its checks and its cost, and links into the timeline", async () => {
    await onPage(s, async (w) => {
      await openTask(s, w, t("kickback"), "Kickback");
      await visits(w.page).first().waitFor();
      const rows = await visits(w.page).allTextContents();
      expect(rows.length).toBe(5);
      expect(rows[0]).toContain("plan");
      expect(rows[0]).toContain("visit 1");
      expect(rows[0]).toMatch(/planner on \S+ \/ \S+/);
      // The second visit of a stage is marked as rework, as the timeline group is.
      expect(rows[2]).toContain("rework");
      // The link scrolls the timeline to that visit.
      await visits(w.page).nth(2).getByRole("link").first().click();
      await expect.poll(() => w.page.url()).toMatch(/\/e-e-/);
      const target = w.page.locator('[data-target="true"]');
      await target.waitFor();
      // The event it names is the one the address names.
      const id = (await target.getAttribute("id")) ?? "";
      expect(id).toMatch(/^e-e-/);
      expect(w.page.url().endsWith(`/${id}`)).toBe(true);
      // A check of a visit carries its final result.
      await openTask(s, w, t("failed"), "gave up after");
      const check = await textOf(
        w.page.locator('[data-slot="visit-check"]').first(),
      );
      expect(check).toContain("change-file");
      // The result that stood comes first, then that it had failed before in the same visit.
      expect(check.indexOf("failed")).toBeLessThan(
        check.indexOf("after failing earlier"),
      );
      expect(check).toContain("3 runs");
      // A review stage names the reviewer the review policy chose, not the role's first mapping.
      await openTask(s, w, t("proof"), "reviewed by");
      const review = await textOf(
        visits(w.page).filter({ hasText: "review" }).first(),
      );
      expect(review).toContain("reviewed by codex / fixture-reviewer");
      expect(review).toContain("the review policy chose it");
    });
  });

  it("the documents block lists them and shows the chosen one in a frame that cannot reach the page", async () => {
    const w = await watchedPage(s);
    try {
      await openTask(s, w, t("completed"), "Documents (2)");
      const block = w.page.getByRole("region", {
        name: "Documents attached to this task",
        exact: true,
      });
      const text = await textOf(block);
      // Every document of the task, with what it is, how large, which version and who attached it.
      expect(text).toContain("Gift message field");
      expect(text).toContain("Checkout mock-up");
      expect(text).toContain("HTML page");
      expect(text).toContain("version 1");
      expect(text).toContain("attached by stage plan, visit 1");
      // The frame cannot reach the page: an empty sandbox, no allow-scripts, no same origin.
      const frame = block.locator('[data-slot="document-frame"]');
      const sandbox = await frame.getAttribute("sandbox");
      expect(sandbox).toBe("");
      expect(sandbox).not.toContain("allow-scripts");
      expect(sandbox).not.toContain("allow-same-origin");
      expect(await frame.getAttribute("src")).toBe(
        `/api/task/${t("completed")}/document/design.html?version=1`,
      );
      // A link opens the same document in its own tab.
      expect(
        await block.locator('[data-slot="document-link"]').getAttribute("href"),
      ).toBe(`/api/task/${t("completed")}/document/design.html?version=1`);
      await frame.scrollIntoViewIfNeeded();
      await w.page
        .frameLocator('[data-slot="document-frame"]')
        .locator("h1")
        .waitFor({ timeout: 10_000 });
      expect(
        await w.page.evaluate<boolean>(
          "document.querySelector('[data-slot=\"document-frame\"]').contentDocument === null",
        ),
      ).toBe(true);
      // Nothing of the design left the origin and nothing was logged, before the hostile one.
      await expectClean(w);

      // The mock-up holds a script that would rename the page, set a global on it and call
      // another origin. It never runs: the frame has no allow-scripts and the policy says
      // script-src 'none'. (The browser logs that refusal, so this comes after the clean check.)
      const title = await w.page.title();
      await block.getByRole("button", { name: "Checkout mock-up" }).click();
      const mock = w.page.locator('[data-slot="document-frame"]');
      expect(await mock.getAttribute("src")).toContain(MOCK_DOCUMENT_NAME);
      await mock.scrollIntoViewIfNeeded();
      await w.page
        .frameLocator('[data-slot="document-frame"]')
        .locator("h1")
        .waitFor({ timeout: 10_000 });
      // The page's title, a global on it and the requests it makes are all untouched.
      expect(await w.page.title()).toBe(title);
      expect(
        await w.page.evaluate<unknown>("window.__ofsDocumentScriptRan"),
      ).toBeUndefined();
      expect(w.outside, "requests to another origin").toEqual([]);
      // The document itself still says what it is: the script changed nothing in it either.
      const inside = w.page
        .frames()
        .find((f) => f.url().includes(MOCK_DOCUMENT_NAME));
      if (inside === undefined) throw new Error("the mock-up frame loaded");
      expect(await inside.title()).toBe("Checkout mock-up");
    } finally {
      await w.context.close();
    }
  });

  it("the task header says what Duration measures and what a cost gap is, and a check with no output says so", async () => {
    await onPage(s, async (w) => {
      await openTask(s, w, t("completed"), "Task completed");
      const head = await textOf(
        w.page.getByRole("region", { name: t("completed"), exact: true }),
      );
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
    });
  });
});
