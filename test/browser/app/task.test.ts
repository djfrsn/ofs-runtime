/**
 * One task's page of the new page over the fixture home: markup in a reply shown as text, a
 * kickback and the answers of a non-interactive operator, a retry, a cancel, a denied permission
 * and a failed check; a turn in flight with and without a runtime process; scores that say
 * whether they are validated, events of an unknown type and a newer schema, a deep link to one
 * event; each stage visit with who ran it, its checks and its cost, linked into the timeline; what
 * Duration measures, what a cost gap is, and that a check with no output says so. Ported from
 * `ui.test.ts` ("views show the fixture" and "what the page says in words").
 */
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MARKUP_IMAGE,
  MARKUP_SCRIPT,
} from "../../../src/ui/fixture/make-fixture-home.js";
import type { Setup } from "../helpers.js";
import { mainText, open, setupApp } from "./support.js";
import {
  gateId,
  onPage,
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
      await open(s, w, `#/task/${t("waiting")}`, "Gate ship opened");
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
      await open(s, w, `#/task/${t("kickback")}`, "Kickback");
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
      await open(
        s,
        w,
        `#/task/${t("retried")}`,
        "The rounding helper is fixed upstream",
      );
      text = await mainText(w);
      expect(text).toContain(
        "The rounding helper is fixed upstream; try again.",
      );
      await open(s, w, `#/task/${t("cancelled")}`, "Superseded by");
      expect(await mainText(w)).toContain(
        "Superseded by the image pipeline work.",
      );
      await open(s, w, `#/task/${t("failed")}`, "gave up after");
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
      await open(s, w, `#/task/${t("running")}`, "Agent turn asked");
      await w.page.getByText(/no runtime process is running it now/).waitFor();
      let text = await mainText(w);
      expect(text).toMatch(
        /Turn started 2026-03-08 \d\d:\d\d:\d\d \([^)]+ ago\); no runtime process is running it now/,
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
          /Turn running since 2026-03-08 \d\d:\d\d:\d\d \([^)]+ ago\)/,
        );
        expect(text).not.toContain("no runtime process is running it now");
      });
      // A task whose turns were all answered shows no note at all.
      await open(s, w, `#/task/${t("completed")}`, "Task completed");
      expect(await mainText(w)).not.toMatch(/Turn (running|started) /);
    });
  });

  it("scores say validated or unvalidated; proof and review events; an unknown type and a newer schema show as stored", async () => {
    await onPage(s, async (w) => {
      await open(s, w, `#/task/${t("proofSecond")}`, "Score Clarity");
      let text = await mainText(w);
      expect(await tagOf(w.page, "Score Docs quality: solid")).toBe(
        "validated",
      );
      expect(await tagOf(w.page, "Score Clarity: clear")).toBe("unvalidated");
      expect(text).toMatch(/proof plan/i);
      expect(text).toMatch(/codex/);
      await open(s, w, `#/task/${t("completed")}`, "Unknown event type");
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
      await open(s, w, `#/task/${t("kickback")}`, "Kickback");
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
      await open(s, w, `#/task/${t("failed")}`, "gave up after");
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
      await open(s, w, `#/task/${t("proof")}`, "Stages");
      const review = await textOf(
        visits(w.page).filter({ hasText: "review" }).first(),
      );
      expect(review).toContain("reviewed by codex / fixture-reviewer");
      expect(review).toContain("the review policy chose it");
    });
  });

  it("the task header says what Duration measures and what a cost gap is, and a check with no output says so", async () => {
    await onPage(s, async (w) => {
      await open(s, w, `#/task/${t("completed")}`, "Task completed");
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
