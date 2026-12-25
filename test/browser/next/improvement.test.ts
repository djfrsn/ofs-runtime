/**
 * The Self-improvement page in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=improvement/<id>`), in light and in dark, where axe finds nothing; the
 * dialog of Run now and the card of what is done, with the motion of what opens; the sizes of the
 * owner's boards at 1440. Over the fixture home: `improvement-live.test.ts`. Every test ends by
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
import { inEachScheme, movesOf, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["to-review", /Tell the implementer to run the tests before it finishes\./],
  ["proposal-open", /This control room's server cannot act\./],
  ["proposal-refused", /the change would allow git push for every worker/],
  ["proposal-dismissed", /Dismissed by release-desk: applied/],
  ["proposal-missing", /The record of this proposal cannot be read\./],
  ["proposal-merged", /its commit is in the repository's current branch/],
  ["nothing-to-review", /Nothing to review/],
  ["empty", /No proposal has been started in this factory yet/],
  ["many", /Show all 23 patterns/],
  ["files-unreadable", /the runtime's defaults are shown: factory\.yaml/],
  ["cannot-be-read", /written by a newer version of the runtime/],
  ["long-names", /with-a-name-that-does-not-fit/],
  ["fields-absent", /Under the threshold/],
  ["asked-list", /At the ship gate/],
  ["asked-waiting", /Approve and start the task/],
  ["asked-machine", /Only you can do this\./],
  ["asked-locked", /was started with --read-only/],
  ["asked-approves", /Approve and start the task/],
  ["asked-refused", /Approve and start the task/],
  ["asked-proposing", /The agent still reads the tasks below\./],
  ["asked-sent-back", /The agent is at work on your note\./],
  ["asked-at-limit", /Its task waits for you at another gate\./],
  ["asked-rejected", /The check already does this/],
  ["asked-in-flight", /which you had changed/],
  ["asked-at-gate", /It waits for your answer at a gate\./],
  ["asked-merged", /its change is merged/],
  ["asked-nothing", /Each task failed for a reason of its own/],
  ["asked-hidden", /3 signals hidden: grades of a scorer/],
  ["loading", /Loading the proposals/],
  ["unavailable", /The control room's server does not answer/],
  ["answer-person", /Rejecting dismisses the proposal, as you\./],
  ["answer-delegate", /foreman-bot is a delegate, and only a person/],
  ["answer-read-only", /was started with --read-only/],
  ["answer-sending", /Approve and merge/],
  ["answer-refused", /Approve and merge/],
  ["answer-too-late", /Approve and merge/],
  ["answer-dismisses", /Approve and merge/],
  ["change-cut", /Only its first lines are shown\./],
  ["change-gone", /its commit is not in the repository any more/],
  ["no-detail", /Task t-k3m9qa/],
  ["plugin-signals", /3 given by plugins/],
  ["proposal-of-plugin", /From the plugin example\.pull-requests/],
  ["plugins-unreadable", /The signals of plugins cannot be read/],
  ["new-loop", /Next three: /],
  ["new-loop-taken", /Create loop/],
  ["new-loop-invalid", /Create loop/],
  ["new-loop-delegate", /only a person makes a loop/],
  ["new-loop-read-only", /was started with --read-only/],
  ["new-loop-branch", /The factory is read from the branch main/],
  ["loops", /Needs a validated scorer/],
  ["loops-delegate", /Needs a validated scorer/],
  ["loops-no-runner", /No runner/],
  ["loops-none", /Agents' complaints/],
  ["loops-not-read", /The loops are not known/],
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

const ROW = ".kit-case";
const DONE = ".kit-cases-done";

const opacityOf = (page: Page, selector: string) =>
  page.evaluate<string>(
    `getComputedStyle(document.querySelector('${selector}')).opacity`,
  );

describe.each(["light", "dark"] as const)("what opens (%s)", (scheme) => {
  it("Run now opens a dialog with the command for what is chosen, and axe finds nothing", async () => {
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
        expect(await dialog.innerText()).toContain(
          "ofs improve --pattern p-5e6f7a8b --factory storefront",
        );
        await dialog.getByRole("textbox").fill("X-checkout");
        await expect
          .poll(() => dialog.innerText())
          .toContain("ofs improve --task X-checkout --factory storefront");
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
        expect(await done.innerText()).toMatch(/Merged[\s\S]*Refused/);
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

describe("the motion of what opens", () => {
  const press = `document.querySelector('${DONE} > summary').click()`;

  it("the rows of Done rise into place over 160 ms", async () => {
    await on(stateAt("to-review"), async (page) => {
      await page.locator(ROW).first().waitFor();
      await settled(page);
      const opening = await movesOf(page, press);
      const rows = opening.filter(({ part }) => part === "kit-cases");
      expect(rows.map(({ what }) => what).toSorted()).toEqual([
        "opacity",
        "translate",
      ]);
      for (const move of rows) {
        expect(move.duration).toBe(160);
        expect(move.easing).toBe("cubic-bezier(0.2, 0.7, 0.2, 1)");
        expect(move.ended).toBe(true);
      }
    });
  });

  it("with reduced motion they are there in one frame", async () => {
    await on(
      stateAt("to-review"),
      async (page) => {
        await page.locator(ROW).first().waitFor();
        await settled(page);
        const moves = await movesOf(page, press);
        expect(moves.filter(({ duration }) => duration > 0)).toEqual([]);
        expect(await opacityOf(page, `${DONE} > .kit-cases`)).toBe("1");
      },
      { reducedMotion: "reduce" },
    );
  });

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
        expect(cursors.length).toBeGreaterThan(6);
        expect(new Set(cursors)).toEqual(new Set(["pointer"]));
      });
    },
  );
});

/** Rounded to the pixel, as the boards are read. */
const near = ({ x, y, width, height }: Box) =>
  [x, y, width, height].map(Math.round);

const styleOf = (page: Page, selector: string, property: string) =>
  page.evaluate<string>(
    `getComputedStyle(document.querySelector('${selector}')).${property}`,
  );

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
    "$device: the fields of a row, 36 high, and no line of the file is cut",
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
          expect(boxes.map(({ height }) => height)).toEqual(
            labels.map(() => 36),
          );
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

describe("the boards' sizes, in a window 1440 wide", () => {
  it("the page: its head, the two columns, a row of a card and the cards beside", async () => {
    await on(stateAt("to-review"), async (page) => {
      await page.setViewportSize({ width: 1440, height: 1220 });
      await page.locator(ROW).first().waitFor();
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, "next-improvement-to-review-1440.png"),
      });
      const find = (selector: string) => boxesOf(page, selector);
      const top = await firstOf(find(".kit-page-head"));
      const from = ({ x, y, width, height }: Box) =>
        [x - top.x, y - top.y, width, height].map(Math.round);
      // The title is 24 pixels in a line of 32; what it is about stands 4 under it, 640 wide.
      const title = await firstOf(find(".kit-page-title"));
      expect(from(title).slice(1)).toEqual(
        [0, title.width, 32].map(Math.round),
      );
      expect(await styleOf(page, ".kit-page-title", "fontSize")).toBe("24px");
      const about = await firstOf(find(".kit-page-about"));
      expect([about.y - title.y - title.height, about.width]).toEqual([4, 640]);
      // The buttons beside it are 36 high; the line of facts stands 10 under the words.
      const buttons = await find(".kit-page-head-action .kit-button");
      expect(buttons.map(({ height }) => height)).toEqual([36, 36]);
      const facts = await firstOf(find(".kit-page-head > .kit-fact-line"));
      expect(facts.y - about.y - about.height).toBe(10);
      // The cards begin 24 under the head: the wide column, 24 of room, and 300 beside.
      const main = await firstOf(find(".kit-with-aside-main"));
      const side = await firstOf(find(".kit-with-aside-side"));
      expect(Math.round(main.y - top.y - top.height)).toBe(24);
      expect(Math.round(side.x - main.x - main.width)).toBe(24);
      expect(Math.round(side.width)).toBe(300);
      const cards = await find(".kit-with-aside-main > *");
      expect(cards).toHaveLength(4);
      for (const [at, card] of cards.entries()) {
        const next = cards[at + 1];
        if (next !== undefined)
          expect(Math.round(next.y - card.y - card.height)).toBe(16);
      }
      // A card's title is 15 pixels, 17 from the card's edge and 15 from its top, in a line of 24.
      const [card] = cards;
      if (card === undefined) throw new Error("there is a card");
      const heading = await firstOf(find("main .kit-section-title"));
      expect([heading.x - card.x, heading.y - card.y, heading.height]).toEqual([
        17, 15, 24,
      ]);
      expect(await styleOf(page, "main .kit-section-title", "fontSize")).toBe(
        "15px",
      );
      // A row: 98 from the next, a tile of 32 at 16 and 14, the title 44 further, a button of 32.
      const [first, second] = await find(ROW);
      if (!first || !second) throw new Error("there are two rows");
      expect(Math.round(second.y - first.y)).toBe(98);
      const tile = await firstOf(find(".kit-case-tile"));
      expect([tile.x - first.x, tile.y - first.y]).toEqual([16, 14]);
      expect([tile.width, tile.height]).toEqual([32, 32]);
      const name = await firstOf(find(".kit-case-title"));
      expect(
        [name.x - tile.x, name.y - first.y, name.height].map(Math.round),
      ).toEqual([44, 14, 20]);
      const review = await firstOf(find(".kit-case-end .kit-button"));
      expect([review.height, Math.round(review.y - first.y)]).toEqual([32, 16]);
      expect(Math.round(first.x + first.width - review.x - review.width)).toBe(
        16,
      );
      // The state beside the name is 20 high, and the kind under it 22.
      const pill = await firstOf(find(".kit-case-line > .kit-pill"));
      const kind = await firstOf(find(".kit-case .kit-kind"));
      expect([pill.height, kind.height]).toEqual([20, 22]);
      expect(Math.round(kind.y - name.y - name.height)).toBe(4);
      // Done, closed: a row of 41 with its name in 14 pixels.
      const done = await firstOf(find(`${DONE} > summary`));
      expect(Math.round(done.height)).toBe(41);
      // Beside: a bar of 6 under the name of a meter, and an amount in a row of 33.
      const bar = await firstOf(find(".kit-meter-track"));
      const meter = await firstOf(find(".kit-meter"));
      expect([bar.height, Math.round(bar.x - meter.x)]).toEqual([6, 16]);
      const amounts = await find(".kit-amount");
      expect(amounts.map(({ height }) => Math.round(height))).toContain(33);
    });
  });

  it("a proposal: the way back, the title, its two lines, and the answer beside", async () => {
    await on(stateAt("proposal-open"), async (page) => {
      await page.setViewportSize({ width: 1440, height: 1100 });
      await page.getByRole("region", { name: "Your answer" }).waitFor();
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, "next-improvement-proposal-1440.png"),
      });
      const find = (selector: string) => boxesOf(page, selector);
      const top = await firstOf(find(".kit-page-head"));
      const back = await firstOf(find(".kit-page-back"));
      const title = await firstOf(find(".kit-page-title"));
      // The way back is a line of 20, and the title begins 12 under it.
      expect([back.y - top.y, back.height]).toEqual([0, 20]);
      expect(title.y - back.y - back.height).toBe(12);
      expect(near(title)[3]).toBe(32);
      const lines = await find(".kit-page-head > .kit-fact-line");
      expect(lines).toHaveLength(2);
      const [state, made] = lines;
      if (!state || !made) throw new Error("there are two lines");
      expect(Math.round(state.y - title.y - title.height)).toBe(8);
      expect(Math.round(made.y - state.y - state.height)).toBe(8);
      expect(Math.round(made.height)).toBe(24);
      // The state has a round dot of 6 in the colour of its mark, not of its word.
      expect(
        await page.evaluate(
          `(() => {
            const dot = document.querySelector(".kit-page-head .kit-pill-dot");
            const { width, height, borderRadius, backgroundColor } = getComputedStyle(dot);
            const probe = document.createElement("i");
            probe.style.color = "var(--ofs-status-warn)";
            dot.append(probe);
            const wanted = getComputedStyle(probe).color;
            probe.remove();
            return [width, height, borderRadius !== "0px", backgroundColor === wanted];
          })()`,
        ),
      ).toEqual(["6px", "6px", true, true]);
      // The answer: three choices of one width, 30 high, on a track of 38.
      const track = await firstOf(find('.kit-tabs[data-look="segments"]'));
      const tabs = await find('.kit-tabs[data-look="segments"] .kit-tab');
      expect(Math.round(track.height)).toBe(38);
      expect(tabs.map(({ height }) => height)).toEqual([30, 30, 30]);
      expect(new Set(tabs.map(({ width }) => Math.round(width))).size).toBe(1);
      // What the record says: a label of 96 before each value.
      const label = await firstOf(find(".kit-pair-row > dt"));
      expect(label.width).toBe(96);
      const side = await firstOf(find(".kit-with-aside-side"));
      expect(Math.round(side.width)).toBe(300);
    });
  });
});

it("a loop: its columns, its button of 28 and its switch, and the row opens its page", async () => {
  await on(stateAt("loops"), async (page) => {
    await page.setViewportSize({ width: 1440, height: 1400 });
    await page.locator(".ofs-loop").first().waitFor();
    await settled(page);
    const find = (selector: string) => boxesOf(page, selector);
    const run = await firstOf(find(".ofs-loop-run > .kit-button"));
    const toggle = await firstOf(find(".ofs-loop-switch .kit-switch"));
    expect([run.height, toggle.width, toggle.height]).toEqual([28, 36, 20]);
    const { x, width } = await firstOf(find(".ofs-loop"));
    expect(Math.round(x + width - toggle.x - toggle.width)).toBe(16);
    // Beside its words and its controls, all of the row is the way to the automation.
    const fact = await firstOf(find(".ofs-loop:nth-child(2) .ofs-loop-fact"));
    await page.mouse.click(fact.x + 2, fact.y + 2);
    await page.getByRole("heading", { name: "Failed grades" }).waitFor();
  });
});

it("what is not built says so in a tooltip: the benchmarks' cost", async () => {
  await on(stateAt("to-review"), async (page) => {
    await page.locator(".kit-amount-off").focus();
    await page.getByRole("tooltip", { name: "Not built yet" }).waitFor();
  });
});

describe("the boards' sizes of a proposal's change, in a window 1440 wide", () => {
  it("the lines of the change, a check and a step of the history", async () => {
    await on(stateAt("proposal-open"), async (page) => {
      await page.setViewportSize({ width: 1440, height: 1100 });
      await page.locator(".kit-change-line").first().waitFor();
      await settled(page);
      const find = (selector: string) => boxesOf(page, selector);
      // The change: a head of 35 over lines of 24, two numbers of 40 and a mark of 25 before the text.
      const head = await firstOf(find(".kit-change-head"));
      expect(Math.round(head.height)).toBe(35);
      const [before, after, sign, text] = await find(
        '.kit-change-line[data-kind="removed"] > *',
      );
      if (!before || !after || !sign || !text) throw new Error("no line");
      expect([before, after, sign].map(({ width }) => width)).toEqual([
        40, 40, 25,
      ]);
      expect([before.height, Math.round(text.x - sign.x - sign.width)]).toEqual(
        [24, 0],
      );
      // A check with a note is 59 from the next, a step of the history 52.
      const checks = await find('.kit-steps[data-look="checks"] > .kit-step');
      const steps = await find(".kit-steps:not([data-look]) > .kit-step");
      expect(
        [checks[0], steps[0]].map((row) => Math.round(row?.height ?? 0)),
      ).toEqual([59, 52]);
    });
  });
});
