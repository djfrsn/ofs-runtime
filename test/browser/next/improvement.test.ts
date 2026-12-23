/**
 * The Self-improvement page in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=improvement/<id>`), in light and in dark, where axe finds nothing; a row
 * that opens its record in place, with the motion of what opens; the sizes of the design; and over
 * the fixture home, a proposal read to its commands, and what the live stream changes, which moves
 * nothing. Every test ends by checking that the policy was not violated and that every request was
 * a GET (`shell-support.ts`). Each state is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { ImproveResponse } from "../../../src/ui/server/api-types.js";
import { rootRunId } from "../../../src/exec/ids.js";
import { Store } from "../../../src/exec/store.js";
import { taskId } from "../app/support-tasks.js";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { movesOf, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["to-review", /Tell the implementer to run the tests before it finishes\./],
  ["proposal-open", /Only a person answers a proposal/],
  ["proposal-refused", /the change would allow git push for every worker/],
  ["proposal-dismissed", /by release-desk: applied/],
  ["proposal-missing", /The record of this proposal cannot be read\./],
  ["pattern-open", /ofs improve --pattern p-5e6f7a8b --factory storefront/],
  ["nothing-to-review", /Nothing to review/],
  ["empty", /No proposal has been started in this factory yet/],
  ["many", /Show all 23 patterns/],
  ["files-unreadable", /the runtime's defaults are shown: factory\.yaml/],
  ["cannot-be-read", /written by a newer version of the runtime/],
  ["long-names", /with-a-name-that-does-not-fit/],
  ["fields-absent", /Under the threshold/],
  ["loading", /Loading the proposals/],
  ["unavailable", /The control room's server does not answer/],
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
  for (const colorScheme of ["light", "dark"] as const)
    it.each(STATES)(
      `%s (${colorScheme}): it says so, axe finds nothing, and no policy is broken`,
      async (state, words) => {
        await on(
          stateAt(state),
          async (page) => {
            // High enough to see the whole page in the picture.
            await page.setViewportSize({ width: 1280, height: 1900 });
            await expect
              .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
              .toMatch(words);
            await settled(page);
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `next-improvement-${state}-${colorScheme}.png`),
            });
            expect(await axeFinds(page)).toEqual([]);
            // The window, the page area and the lists are no wider than they are seen.
            const wider = await page.evaluate<number[]>(
              "[document.documentElement, ...document.querySelectorAll('main, .ofs-records')].map((e) => e.scrollWidth - e.clientWidth)",
            );
            expect(wider.filter((width) => width > 0)).toEqual([]);
          },
          { colorScheme },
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

/** Every heading, card and row of the page, and what is in a row. */
const boxes = (page: Page) =>
  boxesOf(
    page,
    "main h2, main section, .kit-tab, .ofs-record, .ofs-record-row, .ofs-record-tile, .ofs-record-at, .ofs-pair",
  );

async function firstOf(found: Promise<Box[]>): Promise<Box> {
  const [box] = await found;
  if (box === undefined) throw new Error("it is not drawn");
  return box;
}

const ROW = ".ofs-record-row";
const RECORD = ".ofs-record-body";

const opacityOf = (page: Page, selector: string) =>
  page.evaluate<string>(
    `getComputedStyle(document.querySelector('${selector}')).opacity`,
  );

describe.each(["light", "dark"] as const)("opened in place (%s)", (scheme) => {
  it("a row opens its record under it, the address names it, and axe finds nothing", async () => {
    await on(
      stateAt("to-review"),
      async (page) => {
        const row = page.getByRole("button", { name: /^Tell the implementer/ });
        await row.click();
        await page.getByText("Only a person answers a proposal").waitFor();
        await expect.poll(() => opacityOf(page, RECORD)).toBe("1");
        await settled(page);
        expect(await row.getAttribute("aria-expanded")).toBe("true");
        await page.screenshot({
          path: join(SHOTS, `next-improvement-opened-${scheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
        // By keyboard too: the row has the focus after the click, and Enter closes it.
        await page.keyboard.press("Enter");
        await expect.poll(() => page.locator(RECORD).count()).toBe(0);
        expect(await row.getAttribute("aria-expanded")).toBe("false");
      },
      { colorScheme: scheme },
    );
  });

  it("Run now opens a popover with the command, and axe finds nothing", async () => {
    await on(
      stateAt("to-review"),
      async (page) => {
        await page.getByRole("button", { name: "Run now" }).click();
        await page.getByRole("dialog", { name: "Run now" }).waitFor();
        await expect.poll(() => opacityOf(page, ".kit-popover")).toBe("1");
        await page.screenshot({
          path: join(SHOTS, `next-improvement-run-now-${scheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
      },
      { colorScheme: scheme },
    );
  });
});

describe("the motion of a record", () => {
  const press = `document.querySelector('${ROW}').click()`;

  it("it rises into place over 160 ms, and fades out where it stands over 120 ms", async () => {
    await on(stateAt("to-review"), async (page) => {
      await page.locator(ROW).first().waitFor();
      await settled(page);
      const opening = await movesOf(page, press);
      const body = opening.filter(({ part }) => part === "ofs-record-body");
      expect(body.map(({ what }) => what).toSorted()).toEqual([
        "opacity",
        "translate",
      ]);
      for (const move of body) {
        expect(move.duration).toBe(160);
        expect(move.easing).toBe("cubic-bezier(0.2, 0.7, 0.2, 1)");
        expect(move.ended).toBe(true);
      }
      // It starts 8 pixels under its place.
      await settled(page);
      const closing = await movesOf(page, press);
      const leaving = closing.filter(({ part }) => part === "ofs-record-body");
      expect(leaving.map(({ what, duration }) => [what, duration])).toEqual([
        ["opacity", 120],
      ]);
      await expect.poll(() => page.locator(RECORD).count()).toBe(0);
    });
  });

  it("with reduced motion it is there in one frame", async () => {
    await on(
      stateAt("to-review"),
      async (page) => {
        await page.locator(ROW).first().waitFor();
        await settled(page);
        const moves = await movesOf(page, press);
        expect(moves.filter(({ duration }) => duration > 0)).toEqual([]);
        expect(await opacityOf(page, RECORD)).toBe("1");
      },
      { reducedMotion: "reduce" },
    );
  });

  it("everything that can be pressed has the pointer of a hand", async () => {
    await on(stateAt("proposal-open"), async (page) => {
      await page.getByText("Only a person answers a proposal").waitFor();
      const cursors = await page.evaluate<string[]>(
        `[...document.querySelectorAll('main button:not([aria-disabled="true"]), main a[href], main [role="tab"]:not([aria-disabled="true"])')].map((e) => getComputedStyle(e).cursor)`,
      );
      expect(cursors.length).toBeGreaterThan(8);
      expect(new Set(cursors)).toEqual(new Set(["pointer"]));
    });
  });
});

describe("the design's sizes, in a window 1332 by 836", () => {
  it("the cards stand 34 from the sidebar and are 995 wide; a row is 67 from the next, with a tile of 30 and the title 41 from its edge", async () => {
    await on(stateAt("to-review"), async (page) => {
      await page.setViewportSize({ width: 1332, height: 836 });
      await page.locator(ROW).first().waitFor();
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, "next-improvement-to-review-1332.png"),
      });
      const find = (selector: string) => boxesOf(page, selector);
      const sidebar = await firstOf(find(".shell-sidebar"));
      const cards = await find('main section[data-look="list"]');
      expect(cards).toHaveLength(4);
      for (const { x, width } of cards) {
        expect(x - sidebar.width).toBe(34);
        expect(width).toBe(995);
      }
      for (const [at, card] of cards.entries()) {
        const next = cards[at + 1];
        if (next !== undefined) expect(next.y - card.y - card.height).toBe(16);
      }
      const [first, second] = await find(".ofs-record");
      if (!first || !second) throw new Error("there are two rows");
      expect(second.y - first.y).toBe(67);
      const row = await firstOf(find(ROW));
      const tile = await firstOf(find(".ofs-record-tile"));
      const title = await firstOf(find(".ofs-record-title"));
      expect([tile.width, tile.height]).toEqual([30, 30]);
      expect(tile.y - row.y).toBe(13);
      expect(title.x - tile.x).toBe(41);
      // The second line begins 33 under the row's top, and "Open" 17, as the design has them.
      const line = await firstOf(find(".ofs-record-line"));
      const opens = await firstOf(find(".ofs-record-opens"));
      expect([line.y - row.y, opens.y - row.y]).toEqual([33, 17]);
      expect(row.height).toBe(66);
      // The tile stands level with the title of the card, 18 from its edge.
      const [card] = cards;
      expect(tile.x - (card?.x ?? 0)).toBe(19);
      // What stands at the end of the rows stands in columns.
      const ends = (await find(".ofs-record-at")).map(({ x, width }) =>
        Math.round(x + width),
      );
      expect(new Set(ends).size).toBe(1);
      // A chip is 20.6 high, in a tab of 28 that takes the press.
      const chips = await find(".kit-tab-text");
      expect(chips.map(({ height }) => Math.round(height * 10))).toEqual([
        206, 206, 206,
      ]);
      // Beside the title a button is 34 high, and the title of a card is 15 pixels.
      const buttons = await find(
        ".shell-page-head .kit-button[data-size=medium]",
      );
      expect(buttons.map(({ height }) => height)).toEqual([34, 34]);
      expect(
        await page.evaluate<string>(
          "getComputedStyle(document.querySelector('main .kit-section-title')).fontSize",
        ),
      ).toBe("15px");
      const tabs = await find(".kit-tab");
      expect(tabs.map(({ height }) => height)).toEqual([28, 28, 28]);
    });
  });
});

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

/** A pattern that was not there before. */
function patternComes(report: ImproveResponse): void {
  const [pattern] = report.patterns;
  if (pattern === undefined) throw new Error("the fixture has no pattern");
  report.patterns.unshift({
    ...pattern,
    id: "p-00000new",
    label: "a pattern that came",
  });
}

describe("over the fixture home", () => {
  it("a proposal of the fixture opens to its record: its changes, the events behind it and its commands", async () => {
    await on(`/${factory("docs-site")}/improvement`, async (page) => {
      await page.locator(ROW).first().waitFor();
      const open = page
        .getByRole("list", { name: "Proposals to review" })
        .getByRole("button");
      expect(await open.count()).toBe(1);
      await open.focus();
      await page.keyboard.press("Enter");
      await page.getByText("Only a person answers a proposal").waitFor();
      const record = page.locator(RECORD);
      const text = await record.innerText();
      expect(text).toMatch(/workers\/reviewer\/worker\.md/);
      expect(text).toMatch(/ofs improve dismiss p-\S+ --factory docs-site/);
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
      const links = record.getByRole("link");
      expect(await links.count()).toBe(3);
      expect(await links.first().getAttribute("href")).toMatch(
        new RegExp(`^/${factory("docs-site")}/tasks/t-[^/]+/events/e-`),
      );
      expect(new URL(page.url()).search).toMatch(/^\?proposal=p-/);
      await page.getByRole("tab", { name: "Done" }).click();
      const done = page.getByRole("list", {
        name: "Proposals that are merged, dismissed or refused",
      });
      expect(await done.getByRole("button").count()).toBe(2);
      expect(await done.innerText()).toMatch(/Refused[\s\S]*Dismissed/);
      expect(new URL(page.url()).search).toBe("");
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
        // The headings, the cards, the tabs and a row, at the least.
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
    await onChanging(patternComes, async (page, now) => {
      const row = page
        .getByRole("list", { name: "What repeats in this factory's log" })
        .locator(ROW)
        .first();
      const pointed = await row.innerText();
      const was = await boxes(page);
      await row.hover();
      now();
      await page.getByText("1 change is shown when you move away").waitFor();
      expect(await row.innerText()).toBe(pointed);
      expect(await boxes(page)).toEqual(was);
      await page.mouse.move(0, 0);
      await expect.poll(() => row.innerText()).toMatch(/a pattern that came/);
    });
  });
});
