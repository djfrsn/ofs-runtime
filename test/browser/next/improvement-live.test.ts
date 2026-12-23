/**
 * The Self-improvement page over the fixture home, in a real browser: a proposal on its own page,
 * read to its commands, and what the live stream changes, which moves nothing. The states of the
 * page over the made-up server are in `improvement.test.ts`.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { ImproveResponse } from "../../../src/ui/server/api-types.js";
import { rootRunId } from "../../../src/exec/ids.js";
import { Store } from "../../../src/exec/store.js";
import { taskId } from "../app/support-tasks.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on, served, factory } = servedShell();

const ROW = ".kit-case";
const DONE = ".kit-cases-done";

type Box = Record<"x" | "y" | "width" | "height", number>;

/** The box of everything in the page that the selector names. */
const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

/** Every heading, card and row of the page, and what is in a row. */
const boxes = (page: Page) =>
  boxesOf(
    page,
    "main h1, main h2, main section, main details, .kit-case, .kit-case-tile, .kit-case-end, .kit-meter, .kit-amount",
  );

/** Ends a task of the fixture's docs-site once more: the page reads its report again when a task ends. */
function appendToDocs(): void {
  const entry = served()
    .home.factories()
    .find(({ name }) => name === "docs-site");
  if (entry === undefined) throw new Error("the fixture has no docs-site");
  const task = taskId(served(), "proof");
  const writer = Store.open(
    { name: entry.name, root: entry.path },
    { env: served().env },
  );
  try {
    writer.append(
      task,
      [
        {
          type: "task.failed",
          payload: { reason: "a browser test", step: "proof" },
        },
      ],
      { runId: rootRunId(task) },
    );
  } finally {
    writer.close();
  }
}

/** The page over the fixture home, whose report `change` alters once `now` was called. */
async function onChanging(
  change: (report: ImproveResponse) => void,
  body: (page: Page, now: () => void) => Promise<void>,
): Promise<void> {
  let changed = false;
  let known: string[] = [];
  let streaming: Promise<unknown> = Promise.resolve();
  await on(
    `/${factory("docs-site")}/improvement`,
    async (page) => {
      await page.locator(ROW).first().waitFor();
      // The top bar says nothing while the page is live: the stream has answered by then.
      await streaming;
      await expect.poll(() => page.locator(".shell-live").innerText()).toBe("");
      await settled(page);
      await body(page, () => {
        changed = true;
        appendToDocs();
      });
    },
    {
      before: async (page) => {
        streaming = page.waitForResponse("**/api/live");
        await page.route("**/api/improve?*", async (route) => {
          const response = await route.fetch();
          const report: ImproveResponse = await response.json();
          // The event written to wake the page is a signal itself: only `change` alters the report.
          if (!changed) known = report.patterns.map(({ id }) => id);
          report.patterns = report.patterns.filter(({ id }) =>
            known.includes(id),
          );
          if (changed) change(report);
          await route.fulfill({ response, json: report });
        });
      },
    },
  );
}

/** A proposal to review that was not there before. */
function proposalComes(report: ImproveResponse): void {
  const open = report.proposals.find(({ state }) => state === "open");
  if (open === undefined) throw new Error("the fixture has no open proposal");
  report.proposals.unshift({
    ...open,
    id: "p-00000new-1",
    summary: "a proposal that came",
  });
}

describe("over the fixture home", () => {
  it("a proposal of the fixture has a page of its own: its changes, the events behind it and its commands", async () => {
    await on(`/${factory("docs-site")}/improvement`, async (page) => {
      await page.locator(ROW).first().waitFor();
      const open = page
        .getByRole("list", { name: "Proposals to review" })
        .getByRole("link", { name: "Review", exact: true });
      expect(await open.count()).toBe(1);
      await open.focus();
      await page.keyboard.press("Enter");
      await page.getByText("This page only reads.").waitFor();
      // The address names the proposal, after the page.
      expect(new URL(page.url()).pathname).toMatch(
        new RegExp(`^/${factory("docs-site")}/improvement/p-[^/]+$`),
      );
      const text = await page.locator("main").innerText();
      expect(text).toMatch(/workers\/reviewer\/worker\.md/);
      expect(text).toMatch(/merge branch ofs\/improve-p-\S+ with git/);
      expect(text).toMatch(/git diff \S+\.\.\.ofs\/improve-p-/);
      // Neither the server's answer nor the page names a folder of the machine.
      expect(text).toMatch(/Repository\s+[\w.-]+\n/);
      expect(text).toContain("in the repository's folder");
      expect(text).toContain(
        "ofs bench smoke --factory docs-site --out bench-current-smoke.md",
      );
      expect(text).toMatch(
        /in the folder of the proposal's record \(factories\/docs-site-[0-9a-f]+\/improve\/p-\S+ under the runtime's home\)/,
      );
      expect(text).not.toContain(served().dir);
      expect(text).not.toMatch(/(^|\s)\/(Users|home|private|tmp|var)\//);
      // What the agent wrote is drawn as text: its markup is on the page as letters.
      expect(text).toContain("<script>");
      const links = page
        .getByRole("list", { name: "The events behind the proposal" })
        .getByRole("link");
      expect(await links.count()).toBe(3);
      expect(await links.first().getAttribute("href")).toMatch(
        new RegExp(`^/${factory("docs-site")}/tasks/t-[^/]+/events/e-`),
      );
      // Rejecting it is the command that dismisses it.
      await page.getByRole("tab", { name: "Reject" }).click();
      await expect
        .poll(() => page.locator("main").innerText())
        .toMatch(/ofs improve dismiss p-\S+ --factory docs-site/);
      // The way back, and the step of the top bar, lead to the page of all of them.
      const crumb = page
        .getByRole("navigation", { name: "Where you are" })
        .getByRole("link", { name: "Self-improvement" });
      expect(await crumb.getAttribute("href")).toBe(
        `/${factory("docs-site")}/improvement`,
      );
      await page.locator(".kit-page-back").click();
      await page.locator(DONE).waitFor();
      expect(new URL(page.url()).pathname).toBe(
        `/${factory("docs-site")}/improvement`,
      );
      await page.locator(`${DONE} > summary`).click();
      const done = page.getByRole("list", {
        name: "Proposals that are merged, dismissed or refused",
      });
      expect(await done.locator(ROW).count()).toBe(2);
      expect(await done.innerText()).toMatch(/Refused[\s\S]*Dismissed/);
    });
  });

  it("a count that changes over the live stream moves no row and no card", async () => {
    await onChanging(
      (report) => {
        report.signals += 1_000;
        for (const pattern of report.patterns) {
          pattern.signals += 100;
          pattern.tasks += 10;
        }
      },
      async (page, now) => {
        const was = await boxes(page);
        // The headings, the cards and a row, at the least.
        expect(was.length).toBeGreaterThan(12);
        const text = await page.locator("main").innerText();
        now();
        await expect
          .poll(() => page.locator("main").innerText())
          .toMatch(/1,\d{3} signals counted/);
        expect(await page.locator("main").innerText()).not.toBe(text);
        expect(await boxes(page)).toEqual(was);
      },
    );
  });

  it("a row that arrives moves nothing while the pointer is at a row, and is shown when it leaves", async () => {
    await onChanging(proposalComes, async (page, now) => {
      const list = page.getByRole("list", { name: "Proposals to review" });
      const row = list.locator(ROW).first();
      const pointed = await row.innerText();
      const was = await boxes(page);
      await row.hover();
      now();
      await page.getByText("1 change is shown when you move away").waitFor();
      expect(await row.innerText()).toBe(pointed);
      expect(await boxes(page)).toEqual(was);
      await page.mouse.move(0, 0);
      await expect.poll(() => row.innerText()).toMatch(/a proposal that came/);
    });
  });
});
