/**
 * The inbox of the new page over the fixture home: every open gate with what a person reads
 * before answering it and the exact commands; the answered gates, newest first, never labelled a
 * person when a script gave them, and paged; the evidence sheet in a sandboxed frame that runs no
 * script; the navigation's number that says what it counts. Ported from `ui.test.ts` ("inbox").
 */
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MARKUP_SCRIPT } from "../../../src/ui/fixture/make-fixture-home.js";
import { watchedPage, type Setup } from "../helpers.js";
import { expectClean, mainText, open, setupApp } from "./support.js";
import { gateId, onPage, taskId, textOf } from "./support-tasks.js";

let s: Setup;
const t = (name: string) => taskId(s, name);
const g = (name: string) => gateId(s, name);

beforeAll(async () => {
  s = await setupApp();
}, 120_000);
afterAll(async () => {
  await s?.close();
});

/** The answered gates, one list item each. */
const answered = (page: Page) =>
  page.getByRole("list", { name: /^Answered gates/ }).getByRole("listitem");

/** Who gave an answered gate's answer: "person" or "not a person". */
const who = (page: Page, person: boolean) =>
  page
    .getByRole("list", { name: /^Answered gates/ })
    .locator(`[data-slot="who"][data-person="${String(person)}"]`);

describe("inbox", () => {
  it("shows every open gate with the question, the answers, the request, the outputs, the commits and the command", async () => {
    await onPage(s, async (w) => {
      await open(s, w, "#/inbox", "Open gates");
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
      // Each open gate is an article named by its question.
      expect(
        await w.page
          .getByRole("region", { name: /^Open gates/ })
          .getByRole("article")
          .count(),
      ).toBe(3);
      // Markup in the log is text, never markup: the gate card of the gift-message task.
      expect(text).toContain(MARKUP_SCRIPT);
      expect(await w.page.locator("main script").count()).toBe(0);
    });
  });

  it("shows the answered gates, newest first, with the words and never as a person; more load on demand", async () => {
    await onPage(s, async (w) => {
      await open(s, w, "#/inbox", "Answered gates");
      await expect
        .poll(() => answered(w.page).count(), { timeout: 10_000 })
        .toBe(9);
      const text = await mainText(w);
      expect(text).toContain(
        "The estimate must use the warehouse zone, not the browser locale.",
      );
      expect(text).toContain("Showing 9 of 9 answered gates.");
      // Every answer of the fixture but one is a non-interactive operator's, and is never
      // labelled a person; the one the fixture records as typed at a terminal is.
      expect(await who(w.page, true).count()).toBe(1);
      expect(await textOf(who(w.page, true))).toContain("person");
      expect(await who(w.page, false).count()).toBe(8);
      expect(text).toContain("not a person");
      expect(text).toMatch(/via cli — non-interactive/);
    });
  });

  it('pages the answered gates: "Show more" loads the rest', async () => {
    await onPage(s, async (w) => {
      // A smaller first page than the fixture holds, so the button has work to do.
      await w.page.route(
        (url) =>
          url.pathname === "/api/inbox" &&
          url.searchParams.get("answered") === "20" &&
          url.searchParams.get("offset") === null,
        (r) => r.continue({ url: `${s.base}/api/inbox?answered=4` }),
      );
      await open(s, w, "#/inbox", "Answered gates");
      await expect.poll(() => answered(w.page).count()).toBe(4);
      expect(await mainText(w)).toContain("Showing 4 of 9 answered gates.");
      const more = w.page.getByRole("button", {
        name: "Show more answered gates",
      });
      await more.click();
      await expect
        .poll(() => answered(w.page).count(), { timeout: 10_000 })
        .toBe(9);
      expect(await mainText(w)).toContain("Showing 9 of 9 answered gates.");
      await expect.poll(() => more.isHidden()).toBe(true);
    });
  });
});

// The same block as above, in two parts so that neither passes the length a function may have.
describe("inbox", () => {
  it("the evidence sheet is a sandboxed frame that runs no script and loads nothing from outside", async () => {
    const w = await watchedPage(s);
    try {
      await open(s, w, "#/inbox", "Open gates");
      const frames = w.page.locator("iframe");
      expect(await frames.count()).toBe(1);
      const frame = w.page.getByTitle(
        `Evidence sheet of task ${t("proofWaiting")}`,
      );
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
      // The frame loads when it comes near the window: bring it there and wait for the sheet.
      await frame.scrollIntoViewIfNeeded();
      await w.page
        .frameLocator("iframe")
        .locator("h1")
        .waitFor({ timeout: 10_000 });
      // An empty sandbox gives the sheet an opaque origin: the page cannot reach into it, and
      // no script of its own can run.
      expect(
        await w.page.evaluate<boolean>(
          "document.querySelector('iframe').contentDocument === null",
        ),
      ).toBe(true);
      const sheetFrame = w.page
        .frames()
        .find((f) => f.url().endsWith("/sheet"));
      if (sheetFrame === undefined) throw new Error("the sheet frame loaded");
      // The sheet is the whole evidence sheet, and it holds no script of its own.
      expect(await sheetFrame.locator("h1").innerText()).toContain(
        `Evidence for task ${t("proofWaiting")}`,
      );
      expect(await sheetFrame.evaluate<number>("document.scripts.length")).toBe(
        0,
      );
      // Nothing it holds reached another origin (every request of every frame is intercepted).
      await expectClean(w);
      // A script put into the sheet does not run: the frame is sandboxed without allow-scripts
      // and its policy says script-src 'none'. (The browser logs that refusal as a console
      // error, so this comes after the clean check.)
      const ran = await sheetFrame.evaluate<number | undefined>(
        "(() => { const s = document.createElement('script'); s.textContent = 'window.__ran = 1'; document.body.appendChild(s); return window.__ran; })()",
      );
      expect(ran, "a script added to the sheet frame").toBeUndefined();
    } finally {
      await w.context.close();
    }
  });

  it("the navigation says what its number counts, and the overview links to the inbox", async () => {
    await onPage(s, async (w) => {
      await open(s, w, "#/", "Needs you");
      const nav = w.page.getByRole("navigation", { name: "Views" });
      // The badge says what it counts, so a bare "3" beside a view's name is never on its own.
      const inbox = nav.getByRole("link", { name: /^Inbox/ });
      await expect
        .poll(() => textOf(inbox.getByTitle("3 open gates", { exact: true })))
        .toBe("3 open gates");
      expect(await textOf(inbox)).toBe("Inbox3 open gates");
      await w.page
        .getByRole("link", { name: /Open 3 gates in the inbox/ })
        .click();
      await w.page.getByRole("heading", { name: /^Open gates/ }).waitFor();
      expect(w.page.url()).toContain("#/inbox");
      expect(await textOf(nav.getByRole("link", { name: /^Inbox/ }))).toContain(
        "Inbox",
      );
      expect(
        await nav
          .getByRole("link", { name: /^Inbox/ })
          .getAttribute("aria-current"),
      ).toBe("page");
    });
  });
});
