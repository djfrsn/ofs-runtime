/**
 * The activity of a visit in a real browser, where there is a screen to keep still: the middle of
 * a long activity opens and closes without moving what a person looks at; over the fixture home,
 * the calls of a turn that is under way come by themselves at the end of the list and wait behind
 * a button while a person reads further up; and at the width of a phone nothing of the running
 * state is cut off. Every test ends by checking that the policy was not violated and that every
 * request was a GET (`shell-support.ts`).
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { Store } from "../../../src/exec/store.js";
import type { ToolCallRecord } from "../../../src/model/types.js";
import { FIXTURE_NOW } from "../../../src/ui/fixture/make-fixture-home.js";
import { taskId } from "./fixture.js";
import { SHOTS, type Setup } from "../helpers.js";
import { openActivity, servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on, served, factory } = servedShell();

/** How far from the top of the window each element the selector names begins. */
const topsOf = (page: Page, selector: string) =>
  page.evaluate<number[]>(
    `[...document.querySelectorAll(${JSON.stringify(selector)})].map((e) => e.getBoundingClientRect().top)`,
  );

const topOf = async (page: Page, selector: string): Promise<number> => {
  const [top] = await topsOf(page, selector);
  if (top === undefined) throw new Error(`nothing is ${selector}`);
  return top;
};

/** Scrolls the page so that the element is in the middle of the window. */
const toMiddle = (page: Page, selector: string) =>
  page.evaluate(
    `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "center", behavior: "instant" })`,
  );

const LAST_ROW = ".ofs-activity-rows > li:last-child";
const STRIP = "button.ofs-middle-strip";
/** Those of the middle: the row of the activity itself closes from its end by one like them. */
const STRIPS = `.ofs-activity-rows ${STRIP}`;

describe("the middle of a long activity", () => {
  it("opens with its top strip where the block was, and closed from its bottom leaves the rows under it where they are", async () => {
    await on("/workbench/shell?state=task/visit-long", async (page) => {
      await page.setViewportSize({ width: 1332, height: 600 });
      await openActivity(page);
      const block = page.locator(".ofs-middle-hidden");
      await block.waitFor();
      await toMiddle(page, ".ofs-middle-hidden");
      await settled(page);
      const blockAt = await topOf(page, ".ofs-middle-hidden");
      await block.click();
      await page.locator(STRIP).first().waitFor();
      await settled(page);
      expect(await page.locator(STRIPS).count()).toBe(2);
      expect(
        Math.abs((await topOf(page, STRIP)) - blockAt),
      ).toBeLessThanOrEqual(1);
      // The strip that took the block's place has the focus the block had.
      expect(
        await page.evaluate(
          `document.activeElement === document.querySelector(${JSON.stringify(STRIP)})`,
        ),
      ).toBe(true);
      // All the calls of a turn are listed, so the middle is longer than the window.
      await page
        .getByRole("button", { name: /^\d+ tool calls in turn 1$/ })
        .click();
      await page
        .getByRole("button", { name: /^Show \d+ before these$/ })
        .click();
      await page.locator("#call-2-1").waitFor();
      const bottom = page.getByRole("button", {
        name: "Hide the middle, from its bottom",
      });
      await toMiddle(page, `li:has(> ${STRIP}[aria-label$="bottom"])`);
      await settled(page);
      const [stripAt] = await topsOf(page, `${STRIP}[aria-label$="bottom"]`);
      const rowAt = await topOf(page, LAST_ROW);
      const under = await topsOf(
        page,
        `li:has(> ${STRIP}[aria-label$="bottom"]) ~ li`,
      );
      expect(under.length).toBeGreaterThan(3);
      await bottom.click();
      await block.waitFor();
      await settled(page);
      expect(await page.locator(STRIPS).count()).toBe(0);
      expect(
        Math.abs((await topOf(page, LAST_ROW)) - rowAt),
      ).toBeLessThanOrEqual(1);
      // Every row under the middle, not the last alone; the block ends where the strip was.
      const now = await topsOf(page, "li.ofs-middle ~ li");
      expect(now.slice(-under.length).map(Math.round)).toEqual(
        under.map(Math.round),
      );
      expect(stripAt).toBeGreaterThan(0);
      expect(
        await page.evaluate(
          "document.activeElement === document.querySelector('.ofs-middle-hidden')",
        ),
      ).toBe(true);
      // Closed from its top, the rows over it stay: the block is where the strip was.
      await block.click();
      await page.locator(STRIP).first().waitFor();
      await toMiddle(page, STRIP);
      await settled(page);
      const topAt = await topOf(page, STRIP);
      await page.locator(STRIP).first().click();
      await block.waitFor();
      await settled(page);
      expect(
        Math.abs((await topOf(page, ".ofs-middle-hidden")) - topAt),
      ).toBeLessThanOrEqual(1);
    });
  });
});

const RUNNER = "runner-browser.1";
const HOUR = 3_600_000;
const BEGAN = Date.parse("2026-12-01T10:00:00.000Z");

function call(n: number, ended: boolean): ToolCallRecord {
  const made: ToolCallRecord = {
    kind: "execute",
    title: `step ${n}`,
    command: `step ${n}`,
    permission: "allowed",
    startedAt: new Date(BEGAN + n * 5000).toISOString(),
    permissionAt: new Date(BEGAN + n * 5000 + 1000).toISOString(),
  };
  if (ended) {
    made.endedAt = new Date(BEGAN + n * 5000 + 3000).toISOString();
    made.status = "completed";
  }
  return made;
}

/**
 * A runner takes the turn the fixture's log holds open and records that it has made so many
 * calls, the last of them under way: what a runner writes while its agent works.
 */
function record(s: Setup, task: string, calls: number): void {
  const entry = s.home.factories().find((f) => f.name === "storefront");
  if (entry === undefined) throw new Error("the fixture has no storefront");
  const store = Store.open(
    { name: entry.name, root: entry.path },
    { env: s.env, now: () => FIXTURE_NOW },
  );
  try {
    const turn = store.events(task).findLast((e) => e.type === "turn.started");
    const records = store.liveTurns(task);
    const mine = records.find(({ runner }) => runner === RUNNER);
    if (mine === undefined)
      expect(store.acquireLease(task, RUNNER, HOUR).ok).toBe(true);
    // The fixture's runner that died left a record too: this one is the newer.
    const newest = Math.max(0, ...records.map(({ updatedAt }) => updatedAt));
    expect(
      store.putLiveTurn({
        taskId: task,
        sessionKey: `${task}:browser`,
        startedEvent: turn?.id ?? "",
        runner: RUNNER,
        startedAt: BEGAN,
        updatedAt: newest + 2000,
        toolCalls: Array.from({ length: calls }, (_, at) =>
          call(at + 1, at + 1 < calls),
        ),
      }),
    ).toBe(true);
  } finally {
    store.close();
  }
}

/** Every part of the page that can scroll is put at its top or its end. */
const scrollAll = (page: Page, to: "top" | "end") =>
  page.evaluate(
    `for (const e of [document.scrollingElement, ...document.querySelectorAll("main, .shell-main, .shell-content")]) if (e) e.scrollTop = ${to === "top" ? "0" : "e.scrollHeight"}`,
  );

const ROWS = ".ofs-activity-rows > li";

/** The words of a row without what the clock and a new call change: for how long, how many. */
const steady = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .replace(/working for [\dhms ]+/, "working ")
    .replace(/\d+ tool calls so far/, "tool calls so far");
const NOW_ROW = ".ofs-activity-now";

describe("a turn that is under way, over the fixture home", () => {
  it("its calls come by themselves at the end of the list, and wait behind a button while a person reads further up", async () => {
    const id = taskId(served(), "running");
    record(served(), id, 30);
    await on(`/${factory("storefront")}/tasks/${id}`, async (page) => {
      const course = await page.evaluate<{ visits: unknown[] }>(
        `fetch("/api/task/${id}/course").then((answer) => answer.json())`,
      );
      await page.setViewportSize({ width: 1332, height: 420 });
      const stream = page.waitForResponse((answer) =>
        answer.url().endsWith("/api/live"),
      );
      await page.goto(
        new URL(`?stage=${course.visits.length}`, page.url()).href,
      );
      await stream;
      await openActivity(page);
      const now = page.locator(NOW_ROW);
      await now.waitFor();
      expect(await now.innerText()).toMatch(/Running now\s+step 30/);
      expect(await page.locator(".ofs-activity-head").innerText()).toMatch(
        /Live/,
      );
      expect(await page.locator("main").innerText()).toContain(
        "30 tool calls so far",
      );
      // The end of the list is looked at: two more calls come by themselves.
      await scrollAll(page, "end");
      await page.evaluate(
        "document.querySelector('.ofs-list-end').scrollIntoView({ block: 'center', behavior: 'instant' })",
      );
      await settled(page);
      record(served(), id, 32);
      await expect
        .poll(() => now.innerText(), { timeout: 15_000 })
        .toMatch(/Running now\s+step 32/);
      expect(await page.locator(".ofs-latest").count()).toBe(0);
      expect(await page.locator("main").innerText()).toContain(
        "32 tool calls so far",
      );
      // Further up, the end out of sight: what is on the screen stays, and a button says what is new.
      await scrollAll(page, "top");
      await settled(page);
      const head = await topOf(page, ".ofs-activity-head");
      const rows = await topsOf(page, ROWS);
      const words = await page.locator(ROWS).allInnerTexts();
      record(served(), id, 35);
      const latest = page.locator(".ofs-latest button");
      await latest.waitFor({ timeout: 15_000 });
      expect(await latest.innerText()).toMatch(/Latest · 3 new/);
      await settled(page);
      expect(await topOf(page, ".ofs-activity-head")).toBe(head);
      // The row of the call that was under way is an ordinary row now: no row over it moved.
      const rowsNow = await topsOf(page, ROWS);
      expect(rowsNow).toHaveLength(rows.length);
      expect(rowsNow.slice(0, -1)).toEqual(rows.slice(0, -1));
      // The rows are the ones that were there, brought up to date: the turn counts its calls.
      const held = await page.locator(ROWS).allInnerTexts();
      expect(held.slice(0, -1).map(steady)).toEqual(
        words.slice(0, -1).map(steady),
      );
      expect(held.at(-1)).toMatch(/step 32/);
      expect(held.join("\n")).not.toMatch(/step 3[345]/);
      // The button shows them and brings the end of the list into view.
      await latest.click();
      await expect
        .poll(() => page.locator(NOW_ROW).innerText(), { timeout: 10_000 })
        .toMatch(/Running now\s+step 35/);
      await settled(page);
      expect(await page.locator(".ofs-latest").count()).toBe(0);
      const end = await topOf(page, ".ofs-list-end");
      expect(end).toBeGreaterThan(0);
      expect(end).toBeLessThanOrEqual(420);
      expect(await page.locator(ROWS).allInnerTexts()).toEqual(
        expect.arrayContaining([expect.stringMatching(/step 34/)]),
      );
    });
  });
});

const PHONE = { width: 390, height: 844 };

/**
 * Parts of the page that are wider than they are seen, and parts of the activity that reach past
 * the sides of the window. A row that is kept to one line cuts its own words, and must then be a
 * button that shows all of them.
 */
const cutOff = (page: Page) =>
  page.evaluate<string[]>(`(() => {
    const said = (e) => e.tagName + "." + e.className + " " + JSON.stringify((e.textContent ?? "").slice(0, 30));
    const wide = [document.documentElement, ...document.querySelectorAll("main, .ofs-activity, .ofs-visit-card")]
      .filter((e) => e.scrollWidth > e.clientWidth)
      .map((e) => said(e) + " is " + e.scrollWidth + " wide in " + e.clientWidth);
    const past = [...document.querySelectorAll(".ofs-activity-head, .ofs-activity-head *, .ofs-activity-chips *, .ofs-activity-rows > li, .ofs-activity-rows > li *, .ofs-latest")]
      .filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.closest(".kit-spoken, svg, [data-line='one'] *"))
      .filter((e) => {
        const { left, right, width } = e.getBoundingClientRect();
        return width > 0 && (left < -0.5 || right > window.innerWidth + 0.5);
      })
      .map((e) => said(e) + " reaches from " + Math.round(e.getBoundingClientRect().left) + " to " + Math.round(e.getBoundingClientRect().right));
    const shut = [...document.querySelectorAll(".ofs-activity-row .ofs-activity-words[data-line='one']")]
      .filter((e) => e.scrollWidth > e.clientWidth && !e.closest("button.ofs-activity-face"))
      .map((e) => said(e) + " is cut and does not open");
    return [...new Set([...wide, ...past, ...shut])];
  })()`);

describe("at the width of a phone", () => {
  it("nothing of a running visit's activity is cut off, with its middle open and a long command shown whole", async () => {
    await on(
      "/workbench/shell?state=task/visit-running",
      async (page) => {
        await openActivity(page);
        await page.locator(NOW_ROW).waitFor();
        await settled(page);
        expect(await cutOff(page)).toEqual([]);
        // A command of several lines is one line that ends in the row, and all of it when pressed.
        const line = page.locator("#call-11-44 .ofs-activity-words");
        const [row] = await page
          .locator("#call-11-44")
          .evaluateAll((rows) =>
            rows.map((r) => r.getBoundingClientRect().height),
          );
        await page.locator("#call-11-44 button.ofs-activity-face").click();
        await expect.poll(() => line.getAttribute("data-line")).toBe("open");
        await settled(page);
        const [opened] = await page
          .locator("#call-11-44")
          .evaluateAll((rows) =>
            rows.map((r) => r.getBoundingClientRect().height),
          );
        expect(opened ?? 0).toBeGreaterThan((row ?? 0) + 10);
        expect(await line.innerText()).toContain(
          "ls -l test-output/settings.html",
        );
        expect(await cutOff(page)).toEqual([]);
        // The buttons of a row, shown while the focus is in it, stand inside the window too.
        const prompt = page.getByRole("button", {
          name: "Prompt of agent turn 1",
        });
        await prompt.focus();
        await settled(page);
        expect(await cutOff(page)).toEqual([]);
        const [left] = await prompt.evaluateAll((buttons) =>
          buttons.map((button) => button.getBoundingClientRect().left),
        );
        expect(left).toBeGreaterThanOrEqual(0);
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({
          path: join(SHOTS, "next-task-activity-phone.png"),
        });
        await page.getByRole("button", { name: /^Load \d+ more/ }).click();
        await page.locator(STRIP).first().waitFor();
        await page
          .getByRole("button", { name: /^\d+ tool calls earlier in turn 3$/ })
          .click();
        await page.locator("#call-11-41").waitFor();
        await settled(page);
        expect(await cutOff(page)).toEqual([]);
      },
      { before: (page) => page.setViewportSize(PHONE) },
    );
  });
});
