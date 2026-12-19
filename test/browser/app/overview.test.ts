/**
 * The overview of the new page over the fixture home: the gates that need a person, the failed
 * task with its retry command, the factory cards and the run slots; what "Needs you" counts and
 * the document title that carries the count; whether a runtime process is alive, and the header
 * badge that names the event feed. Ported from `ui.test.ts` ("views show the fixture" and "what
 * the page says in words").
 */
import { tmpdir } from "node:os";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FIXTURE_NOW } from "../../../src/ui/fixture/make-fixture-home.js";
import { TEMP_BASE, type Setup } from "../helpers.js";
import { open, setupApp } from "./support.js";
import {
  appendError,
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

describe("views show the fixture", () => {
  it("overview: the gates that need a person, failed tasks, factory cards, run slots", async () => {
    await onPage(s, async (w) => {
      await open(s, w, "#/", "Needs you");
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
      // Each gate's answer command has its own copy button, named by the command it copies.
      expect(
        await w.page
          .getByRole("button", {
            name: `Copy: ofs answer ${g("waitingShip")} approve`,
          })
          .count(),
      ).toBe(1);
    });
  });
});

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
    await onPage(s, async (w) => {
      await open(s, w, "#/", "Needs you");
      const needs = w.page.getByRole("region", { name: /^Needs you/ });
      // Three open gates and one failed task: the strip says both, in the words of the two lists
      // under it and of the navigation's badge.
      expect(await textOf(needs.locator('[data-slot="count-what"]'))).toBe(
        "3 open gates · 1 failed task",
      );
      // The number beside the heading says what it counts, to the eye in its tooltip and to a
      // screen reader in its text.
      const badge = needs.locator('[data-slot="count-badge"]').first();
      expect(await badge.getAttribute("title")).toBe(
        "4 3 open gates · 1 failed task",
      );
      expect(await textOf(badge)).toBe("4 3 open gates · 1 failed task");
      // The document title carries the same count while it is above zero.
      await expect
        .poll(() => w.page.title(), { timeout: 10_000 })
        .toBe("(4) Overview · ofs control room");
      const text = await needs.innerText();
      expect(text).toContain(`ofs retry ${t("failed")}`);
      expect(text).toContain(
        "Only a person retries a task, in their own terminal.",
      );
      // The same copy widget the gates use.
      const retry = `Copy: ofs retry ${t("failed")} (continue the failed task)`;
      expect(await needs.getByRole("button", { name: retry }).count()).toBe(1);
      // The task's own page says the same thing, with the same widget: a reader who followed the
      // link from the strip does not have to go back for the command.
      await needs
        .getByRole("link", { name: t("failed"), exact: true })
        .first()
        .click();
      await w.page.getByText("gave up after").first().waitFor();
      const head = w.page.getByRole("region", { name: t("failed") });
      const page = await textOf(head);
      expect(page).toContain(`ofs retry ${t("failed")}`);
      expect(page).toContain(
        "Only a person retries a task, in their own terminal.",
      );
      expect(await head.getByRole("button", { name: retry }).count()).toBe(1);
      // A task that has not failed carries no retry command.
      await open(s, w, `#/task/${t("completed")}`, "Task completed");
      expect(
        await w.page.getByRole("button", { name: /^Copy: ofs retry / }).count(),
      ).toBe(0);
      // A view with no count of its own still carries it: the title is the page's, not the view's.
      await open(s, w, "#/numbers", "Tasks that finished");
      await expect
        .poll(() => w.page.title(), { timeout: 10_000 })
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
              now: new Date(FIXTURE_NOW).toISOString(),
              open: 3,
              failed: 2,
              needsYou: 5,
            }),
          }),
      );
      appendError(s, t("queued"), "appended to make the page ask again");
      await expect
        .poll(() => w.page.title(), { timeout: 10_000 })
        .toBe("(5) Numbers · ofs control room");
    });
  });

  it("the overview says whether a runtime process is alive, and the header badge names the event feed", async () => {
    await onPage(s, async (w) => {
      await open(s, w, "#/", "Needs you");
      const state = w.page
        .getByRole("status")
        .filter({ hasText: "runtime process" });
      expect(await textOf(state)).toBe(
        "no runtime process: queued and running tasks will not move",
      );
      // The header badge is about this page's feed of events, and says so in its text.
      const feed = w.page
        .getByRole("banner")
        .getByRole("status")
        .filter({ hasText: "event feed" });
      await expect
        .poll(() => textOf(feed), { timeout: 10_000 })
        .toBe("event feed: live");
      await whileRuntimeRuns(s, async () => {
        await w.page.reload();
        await w.page
          .getByText("runtime process running")
          .waitFor({ timeout: 10_000 });
        expect(await textOf(state)).toBe("runtime process running");
      });
    });
  });
});
