/**
 * The Self-improvement page in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=improvement/<id>`), in light and in dark, where axe finds nothing; the
 * dialog of Run now and the card of what is done; the form of a new loop; and what a press on a
 * loop opens. Over the fixture home: `improvement-live.test.ts`. Every test ends by
 * checking that the policy was not violated and that every request was a GET
 * (`shell-support.ts`). Each state is also written as a picture to `test-output/ui-screenshots`,
 * for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

/** The fullest, the longest and the empty states, and those drawn in a way of their own. The page's own tests open the others. */
const STATES: [state: string, words: RegExp][] = [
  ["to-review", /Tell the implementer to run the tests before it finishes\./],
  ["proposal-open", /This control room's server cannot act\./],
  ["proposal-merged", /its commit is in the repository's current branch/],
  ["nothing-to-review", /Nothing to review/],
  ["empty", /No proposal has been started in this factory yet/],
  ["many", /Show all \d+ patterns/],
  ["long-names", /with-a-name-that-does-not-fit/],
  ["asked-list", /At the ship gate/],
  ["asked-locked", /was started with --read-only/],
  ["asked-at-gate", /It waits for your answer at a gate\./],
  ["loading", /Loading the proposals/],
  ["unavailable", /The control room's server does not answer/],
  ["answer-person", /Rejecting dismisses the proposal, as you\./],
  ["change-cut", /Only its first lines are shown\./],
  ["plugin-signals", /\d+ given by plugins/],
  ["new-loop", /Next three: /],
  ["loops", /Needs a validated scorer/],
  ["loops-none", /Agents' complaints/],
];

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

const stateAt = (state: string) =>
  `/workbench/shell?state=improvement/${state}`;

describe("every state of the Self-improvement page", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (state, words) => {
      await on(stateAt(state), (page) =>
        inEachScheme(page, async (colorScheme) => {
          // High enough to see the whole page in the picture.
          await page.setViewportSize({ width: 1280, height: 1900 });
          await expect
            .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
            .toMatch(words);
          // A state that is loading keeps its read open, by design.
          await settled(page, { reading: state.endsWith("loading") });
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(SHOTS, `next-improvement-${state}-${colorScheme}.png`),
          });
          expect(await axeFinds(page)).toEqual([]);
          // The window, the page area and the lists are no wider than they are seen.
          const wider = await page.evaluate<number[]>(
            "[document.documentElement, ...document.querySelectorAll('main, .ofs-loops, .kit-cases, .kit-meters, .kit-entries')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
        }),
      );
    },
  );
});

type Box = Record<"x" | "y" | "width" | "height", number>;

/** The box of everything in the page that the selector names. */
const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

async function firstOf(found: Promise<Box[]>): Promise<Box> {
  const [box] = await found;
  if (box === undefined) throw new Error("it is not drawn");
  return box;
}

const DONE = ".kit-cases-done";

const opacityOf = (page: Page, selector: string) =>
  page.evaluate<string>(
    `getComputedStyle(document.querySelector('${selector}')).opacity`,
  );

describe.each(["light", "dark"] as const)("what opens (%s)", (scheme) => {
  it("Run now opens a dialog, axe finds nothing, and Escape closes it", async () => {
    await on(
      stateAt("to-review"),
      async (page) => {
        await page
          .getByRole("button", { name: "Run now", exact: true })
          .click();
        const dialog = page.getByRole("dialog", { name: "Start a proposal" });
        await dialog.waitFor();
        await expect.poll(() => opacityOf(page, ".kit-dialog")).toBe("1");
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-improvement-run-now-${scheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
        await page.keyboard.press("Escape");
        await expect.poll(() => dialog.count()).toBe(0);
      },
      { colorScheme: scheme },
    );
  });

  it("Done opens to its rows by pointer and by keyboard, and axe finds nothing", async () => {
    await on(
      stateAt("to-review"),
      async (page) => {
        const done = page.locator(DONE);
        await done.locator("summary").click();
        await expect.poll(() => done.getAttribute("open")).toBe("");
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-improvement-done-${scheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
        // The summary has the focus after the click, and Enter closes it.
        await page.keyboard.press("Enter");
        await expect.poll(() => done.getAttribute("open")).toBeNull();
      },
      { colorScheme: scheme },
    );
  });
});

describe("the pointer", () => {
  it.each(["to-review", "proposal-open"])(
    "everything that can be pressed in %s has the pointer of a hand",
    async (state) => {
      await on(stateAt(state), async (page) => {
        await page.locator("main h1").waitFor();
        await page.locator("main section").first().waitFor();
        await settled(page);
        const cursors = await page.evaluate<string[]>(
          `[...document.querySelectorAll('main button:not([aria-disabled="true"]), main a[href], main summary, main [role="tab"]:not([aria-disabled="true"])')].map((e) => getComputedStyle(e).cursor)`,
        );
        expect(cursors.length).toBeGreaterThan(0);
        expect(new Set(cursors)).toEqual(new Set(["pointer"]));
      });
    },
  );
});

const LOOP_ROWS = [
  ["Problem", "Stage"],
  ["Problems", "Different tasks", "Seen in the last"],
  ["Repeat", "At", "Time zone"],
];

describe("the form of a new loop", () => {
  it.each([
    { device: "desktop", width: 1440, sideBySide: true },
    { device: "laptop", width: 1280, sideBySide: true },
    { device: "phone", width: 390, sideBySide: false },
  ])(
    "$device: the fields of a row are as high as each other, and no line of the file is cut",
    async ({ device, width, sideBySide }) => {
      await on(stateAt("new-loop"), async (page) => {
        await page.setViewportSize({ width, height: 1900 });
        await page.getByText("Next three: ").waitFor();
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-improvement-new-loop-${device}.png`),
        });
        const boxOf = async (label: string) => {
          const box = await page
            .getByLabel(label, { exact: true })
            .and(page.locator("input, select"))
            .boundingBox();
          if (box === null) throw new Error(`${label} is not drawn`);
          return box;
        };
        for (const labels of LOOP_ROWS) {
          const boxes = await Promise.all(labels.map(boxOf));
          if (sideBySide)
            expect(new Set(boxes.map(({ height }) => height)).size).toBe(1);
          const tops = new Set(boxes.map(({ y }) => y));
          expect(tops.size === 1, labels.join()).toBe(sideBySide);
        }
        // The comment that says from what the time was converted is the longest line.
        const file = page.getByRole("region", { name: "The file it writes" });
        expect(await file.innerText()).toContain("# In UTC: ");
        const cut = await page.evaluate<number>(
          "(() => { const e = document.querySelector('.kit-code'); return e.scrollWidth - e.clientWidth; })()",
        );
        expect(cut).toBe(0);
      });
    },
  );
});

it("a loop: a press on its words, which are no control, opens its page", async () => {
  await on(stateAt("loops"), async (page) => {
    await page.setViewportSize({ width: 1440, height: 1400 });
    await page.locator(".ofs-loop").first().waitFor();
    await settled(page);
    // Beside its words and its controls, all of the row is the way to the automation.
    const fact = await firstOf(
      boxesOf(page, ".ofs-loop:nth-child(2) .ofs-loop-fact"),
    );
    await page.mouse.click(fact.x + 2, fact.y + 2);
    await page.getByRole("heading", { name: "Failed grades" }).waitFor();
  });
});
