// @walks states
/**
 * Every page of the control room at the width of a phone, 390 x 844: the page is no wider than the
 * window, no text runs past the sides of its box, and no word is broken to letters. The states
 * are the crowded ones of each page, over its made-up server (`/workbench/shell?state=<page>/<id>`);
 * that every state is drawn, and the colours, are the tests of the pages themselves.
 *
 * Each page of the control room is a test of its own, so a test's time grows with the states of its
 * page and not with every state there is. The states of a page load one after another in one
 * browser page and are read once, in light: a width does not depend on a colour. What is wrong is
 * collected, so one run names every state that has a fault.
 */
import type { Page } from "playwright";
import { expect, it } from "vitest";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on } = servedShell();

const PHONE = { width: 390, height: 844 };

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES = [
  "dashboard/one-of-each",
  "dashboard/one-factory-waits",
  "dashboard/none-merged",
  "dashboard/numbers-not-available",
  "dashboard/long-names",
  "dashboard/plan-long-names",
  "tasks/one-of-each",
  "tasks/long-names",
  "tasks/plans",
  "tasks/plans-queue",
  "tasks/plans-unread",
  "tasks/plans-long-names",
  "tasks/queue-board",
  "tasks/queue-long-names",
  "tasks/drafts",
  "tasks/draft",
  "tasks/draft-long-names",
  "tasks/board",
  "tasks/board-finished",
  "tasks/board-long-names",
  "task/waiting",
  "task/checks-many",
  "task/failed",
  "task/long-names",
  "task/visit-long-names",
  "task/visit-running",
  "task/visit-talk",
  "task/kind-review",
  "task/kind-answer",
  "task/kind-asked",
  "task/kind-conflict",
  "task/kind-delivery",
  "new-task/long-names",
  "inbox/waiting",
  "inbox/answered",
  "blueprint/overview",
  "workers/long-names",
  "workers/worker",
  "automations/long-names",
  "automations/one-long-names",
  "scorers/long-names",
  "scorers/label-long",
  "improvement/long-names",
  "improvement/proposal-open",
  "benchmarks/long-names",
  "benchmarks/result-seven",
  "benchmarks/verdict-winner",
  "benchmarks/verdict-no-winner",
  "benchmarks/verdict-long-names",
  "benchmarks/new-run-twenty",
  "benchmarks/new-run-long-names",
  "benchmarks/run-going",
  "benchmarks/run-cancelled",
  "benchmarks/trials",
  "benchmarks/trial-failed",
  "benchmarks/trial-long-names",
  "metrics/long-names",
  "metrics/spend-long-names",
  "metrics/efficiency-long-names",
  "definition/long-names",
  "settings/long-text",
  "settings/long-text-gates",
];

/** The pages the states are of: what stands before the slash. */
const PAGES = new Set(
  STATES.map((state) => state.slice(0, state.indexOf("/"))),
);

/**
 * What is wrong with the page as it is drawn. A box that scrolls sideways by itself (a table, a
 * file, the drawing of the Blueprint) may hold what is wider than it, so what is in one is not
 * read; the page area is no such box. What is only spoken is not on the screen, and the words of a
 * drawing are placed by it. A text of more than 60 characters may end in an ellipsis: the names of
 * the made-up states have over a hundred. A line may pass its box by the space it wraps at. A word
 * counts as broken to letters when its lines hold two of them or less. In an activity, a row that
 * is kept to one line may be cut where a press shows all of it, as may a row of a question, and the
 * start of a name whose end is kept, which is shown whole on focus. Over its part of the slots bar
 * a name may be cut, or gone, only where the part is narrower than the name and its percent: a lane's
 * is whole in the lane's head, that of other work in Reserve slots for whoever may change them. The
 * buttons of a row, which are placed over it from its end, are held against the row.
 */
const FAULTS = `(() => {
  const main = document.querySelector("main");
  const faults = new Set(
    [document.documentElement, main]
      .filter((e) => e.scrollWidth > e.clientWidth)
      .map((e) => e.tagName + " is " + e.scrollWidth + " wide in " + e.clientWidth),
  );
  const said = (text) => JSON.stringify(text.trim().slice(0, 40));
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let text; (text = texts.nextNode()); ) {
    const holder = text.parentElement;
    if (text.data.trim() === "" || !holder.checkVisibility({ visibilityProperty: true })) continue;
    if (holder.closest(".kit-spoken, script, style, svg, [aria-hidden='true']")) continue;
    range.selectNodeContents(text);
    const drawn = range.getBoundingClientRect();
    if (drawn.width === 0) continue;
    let scrolls = false;
    for (let box = holder; box !== null && box !== main; box = box.parentElement) {
      if (
        (box.matches(".ofs-activity-words[data-line='one']") && box.closest("button.ofs-activity-face")) ||
        (box.matches(".ofs-question-text") && box.closest(".ofs-line-fold")) ||
        box.matches(".ofs-fact-name > code > :first-child")
      ) {
        scrolls = true;
        break;
      }
      if (box.matches(".ofs-slots-name > span")) {
        const line = box.parentElement;
        const percent = line.querySelector("b");
        const beside =
          percent === null ? 0 : percent.getBoundingClientRect().width + parseFloat(getComputedStyle(line).columnGap);
        const place = line.getBoundingClientRect();
        if (drawn.width + beside > place.width) {
          scrolls = true;
          break;
        }
        if (drawn.bottom <= place.top) faults.add(said(text.data) + " is gone where it has room");
      }
      if (box.matches(".ofs-activity-actions")) box = box.closest(".ofs-activity-row") ?? box;
      const { display, overflowX, textOverflow } = getComputedStyle(box);
      if (display === "inline" || display === "contents") continue;
      if (/auto|scroll/.test(overflowX) && box.scrollWidth > box.clientWidth) {
        scrolls = true;
        break;
      }
      const { left, right } = box.getBoundingClientRect();
      if (drawn.left < left - 4 || drawn.right > right + 4) {
        if (textOverflow !== "ellipsis" || text.data.length <= 60)
          faults.add(said(text.data) + " is wider than " + box.tagName + "." + box.className);
        break;
      }
    }
    if (scrolls) continue;
    for (const { index, 0: word } of text.data.matchAll(/[\\p{L}\\p{N}]{4,}/gu)) {
      range.setStart(text, index);
      range.setEnd(text, index + word.length);
      const lines = new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size;
      if (lines > 1 && word.length / lines <= 2) faults.add(said(word) + " is on " + lines + " lines");
    }
  }
  return [...faults];
})()`;

const faultsOf = async (page: Page, state: string): Promise<string[]> => {
  await page.goto(new URL(`/workbench/shell?state=${state}`, page.url()).href);
  await page.locator("main h1, main h2").first().waitFor();
  await settled(page);
  return page.evaluate<string[]>(FAULTS);
};

it.each([...PAGES])(
  "reads well on the page %s: nothing is cut off and no word is broken to letters",
  async (name) => {
    const states = STATES.filter((state) => state.startsWith(`${name}/`));
    await on(
      `/workbench/shell?state=${states[0] ?? ""}`,
      async (page) => {
        const found: Record<string, string[]> = {};
        for (const state of states) {
          const faults = await faultsOf(page, state);
          if (faults.length > 0) found[state] = faults;
        }
        expect(found).toEqual({});
      },
      { before: (page) => page.setViewportSize(PHONE) },
    );
  },
);
