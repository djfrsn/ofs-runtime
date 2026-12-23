/**
 * A visit of a task in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=task/<id>`), in light and in dark, where axe finds nothing; a stage
 * that opens in place and moves nothing above it; the address of one event; and over the fixture
 * home, that a new event is added without moving what is on the screen and that a text loaded on
 * demand is drawn as text. Every test ends by checking that the policy was not violated and that
 * every request was a GET (`shell-support.ts`).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { rootRunId } from "../../../src/exec/ids.js";
import { Store } from "../../../src/exec/store.js";
import { taskId } from "../app/support-tasks.js";
import { SHOTS, type Setup } from "../helpers.js";
import { servedSections, settled } from "./support.js";
import { servedShell } from "./shell-support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  [
    "stage-open",
    /Ran on claude-code · opus · visit 1 of 4[\s\S]*1 request denied:/,
  ],
  [
    "visit",
    /visit 1 of 4[\s\S]*Passed after failing once[\s\S]*unknown event kind, shown as sent/,
  ],
  ["visit-review", /review[\s\S]*visit 1 of 4[\s\S]*This visit had no checks/],
  ["visit-running", /Running[\s\S]*visit 1 of 4/],
  ["visit-long", /Showing 100 of 260 events/],
  ["visit-filtered", /No event of this kind in this visit/],
  ["event", /visit 1 of 4[\s\S]*Denied/],
  ["event-runtime", /Runtime steps[\s\S]*Step\b|Runtime steps/],
  ["event-no-visit", /All events of this task/],
  ["event-missing", /This task has no event e-none/],
  ["events-all", /All events of this task[\s\S]*Stage\s+review\s+entered/],
  ["visit-old-server", /visit 1 of 4[\s\S]*Not available/],
  ["stage-open-old-server", /Ran on claude-code · opus · visit 1 of 4/],
  ["visit-long-names", /a-stage-with-a-name-that-does-not-fit/],
];

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

describe("every state of a visit of a task", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(STATES)(
      `%s (${colorScheme}): it says so, axe finds nothing, and no policy is broken`,
      async (state, words) => {
        await on(
          `/workbench/shell?state=task/${state}`,
          async (page) => {
            await page.setViewportSize({ width: 1332, height: 1900 });
            await expect
              .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
              .toMatch(words);
            await settled(page);
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `next-task-visit-${state}-${colorScheme}.png`),
            });
            expect(await axeFinds(page)).toEqual([]);
            // The window and the page area are no wider than they are seen.
            const wider = await page.evaluate<number[]>(
              "[document.documentElement, ...document.querySelectorAll('main, .ofs-record-page, .ofs-stages, .ofs-visit-card, .ofs-activity')].map((e) => e.scrollWidth - e.clientWidth)",
            );
            expect(wider.filter((width) => width > 0)).toEqual([]);
            // Nothing says "run" for a task; a stage runs.
            expect(await page.locator("main").innerText()).not.toMatch(
              /\b(?<!has )runs?\b(?! again)/,
            );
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

const at1332 = (
  state: string,
  part: string,
  body: (page: Page) => Promise<void>,
  height = 900,
) =>
  on(`/workbench/shell?state=task/${state}`, async (page) => {
    await page.setViewportSize({ width: 1332, height });
    await page.locator(part).first().waitFor();
    await settled(page);
    await body(page);
  });

describe("a stage opened in place", () => {
  it("opens under its line with a move of its own, moves nothing above it, and what comes late takes the room that was kept", async () => {
    await at1332("stage-open", ".ofs-stage-more", async (page) => {
      // The fourth stage is open by the address; the first is opened here.
      expect(await page.locator(".ofs-stage-more").count()).toBe(1);
      const above =
        "main h1, .ofs-record-page-marks, .ofs-record-page-bubble, .ofs-stage-strip, .ofs-record-page-side .ofs-side-card, .ofs-fact-row";
      const was = await boxesOf(page, above);
      expect(was.length).toBeGreaterThan(8);
      const [button] = await boxesOf(page, ".ofs-stage-opens");
      const rows = await boxesOf(page, ".ofs-stage-row");
      // Opened by a click in the page, and looked at from the first frame on: how see-through
      // the new part is, how high, and what moves it.
      const seen = await page.evaluate<
        { opacity: number; height: number; moves: string[] }[]
      >(`new Promise((resolve) => {
        const seen = [];
        document.querySelector('.ofs-stage-opens').click();
        const look = () => {
          const part = document.querySelector('.ofs-stage-more');
          if (part) seen.push({
            opacity: Number(getComputedStyle(part).opacity),
            height: Math.round(part.getBoundingClientRect().height),
            moves: part.getAnimations().map((a) => a.animationName + ' ' + a.effect.getComputedTiming().duration),
          });
          if (seen.length < 60 && !(seen.length > 3 && seen.at(-1).opacity === 1)) requestAnimationFrame(look);
          else resolve(seen);
        };
        requestAnimationFrame(look);
      })`);
      expect(seen[0]?.moves).toEqual(["ofs-stage-more-in 160"]);
      // It was seen on its way in, and it ended wholly there.
      expect(seen.some(({ opacity }) => opacity < 1)).toBe(true);
      expect(seen.at(-1)?.opacity).toBe(1);
      await settled(page);
      expect(await page.locator(".ofs-stage-more").count()).toBe(2);
      expect(
        await page
          .locator(".ofs-stage-opens")
          .first()
          .getAttribute("aria-expanded"),
      ).toBe("true");
      expect(await boxesOf(page, above)).toEqual(was);
      expect((await boxesOf(page, ".ofs-stage-opens"))[0]).toEqual(button);
      expect((await boxesOf(page, ".ofs-stage-row"))[0]).toEqual(rows[0]);
      // What is under it went down by its height, and by nothing more once the visit was read.
      const [more] = await boxesOf(page, ".ofs-stage-more");
      const after = await boxesOf(page, ".ofs-stage-row");
      expect((after[1]?.y ?? 0) - (rows[1]?.y ?? 0)).toBe(more?.height);
      expect(new Set(seen.map(({ height }) => height))).toEqual(
        new Set([Math.round(more?.height ?? 0)]),
      );
      // Closed again, everything is where it was.
      await page.locator(".ofs-stage-opens").first().click();
      await expect.poll(() => page.locator(".ofs-stage-more").count()).toBe(1);
      await settled(page);
      expect(await boxesOf(page, ".ofs-stage-row")).toEqual(rows);
    });
  });

  it("its link, and the line of how long the stage worked, lead to the stage's own page", async () => {
    await at1332("stage-open", ".ofs-stage-more", async (page) => {
      expect(
        await page
          .getByRole("link", { name: "Worked for 21m 5s" })
          .getAttribute("href"),
      ).toMatch(/\?stage=4$/);
      await page.getByRole("link", { name: "Open stage" }).click();
      await page.locator(".ofs-visit-card").waitFor();
      expect(await page.locator("main").innerText()).toMatch(/visit 1 of 4/);
    });
  });
});

describe("the address of one event", () => {
  it("opens the visit the event is of, with its row marked and in view", async () => {
    await at1332(
      "event",
      ".ofs-activity-row[aria-current=true]",
      async (page) => {
        const marked = await boxesOf(
          page,
          ".ofs-activity-row[aria-current=true]",
        );
        expect(marked).toHaveLength(1);
        const [row] = marked;
        const [top] = await boxesOf(page, ".shell-top");
        // Under the top bar and over the window's end: it was brought there, far down the page.
        expect(row?.y).toBeGreaterThan((top?.y ?? 0) + (top?.height ?? 0));
        expect((row?.y ?? 0) + (row?.height ?? 0)).toBeLessThan(600);
        expect(
          await page.evaluate<number>(
            "Math.max(...[document.scrollingElement, ...document.querySelectorAll('main, .shell-main, .shell-content')].map((e) => e?.scrollTop ?? 0))",
          ),
        ).toBeGreaterThan(0);
        expect(
          await page.locator("#event-e-denied1").getAttribute("aria-current"),
        ).toBe("true");
      },
      600,
    );
  });
});

describe("a text loaded on demand", () => {
  it("the stored event of the made-up check is text: what would be markup is read, and does nothing", async () => {
    await at1332("visit", "#event-e-check1", async (page) => {
      const row = page.locator("#event-e-check1");
      await row.hover();
      await row.getByRole("button", { name: /View JSON/ }).click();
      const text = row.locator("pre");
      await text.waitFor();
      expect(await text.innerText()).toContain(
        "<script>window.reached = true</script><b>bold</b>",
      );
      expect(await row.locator("pre script, pre b").count()).toBe(0);
      expect(await page.evaluate("window.reached")).toBeUndefined();
      // The event of a kind nobody knows shows what it carries, the same way.
      const unknown = page.locator("#event-e-unknown1");
      expect(await unknown.innerText()).toMatch(
        /x-review-bot\.sampled[\s\S]*unknown event kind, shown as sent/,
      );
      expect(await unknown.locator("pre").innerText()).toContain(
        '"picked": true',
      );
    });
  });
});

const OUTPUT =
  '1 failing\n<script>window.reached = true</script><img src=x onerror="window.reached = true">';

/** Appends a check that failed to a task's log, the way the runtime writes one, with its output kept as a text. */
function appendCheck(s: Setup, task: string): void {
  const entry = s.home.factories().find((f) => f.name === "storefront");
  if (entry === undefined) throw new Error("the fixture has no storefront");
  const writer = Store.open(
    { name: entry.name, root: entry.path },
    { env: s.env },
  );
  try {
    writer.append(
      task,
      [
        {
          type: "check.ran",
          payload: {
            visit: 1,
            attempt: 1,
            name: "made-up-check",
            command: "npm test -- made-up",
            passed: false,
            exitCode: 1,
            timedOut: false,
            durationMs: 1000,
            output: writer.putText(OUTPUT),
          },
        },
      ],
      { runId: rootRunId(task) },
    );
  } finally {
    writer.close();
  }
}

describe("over the fixture home", () => {
  it("a new event is added under the others without moving them, and its output, asked for, is text", async () => {
    const id = taskId(served(), "waiting");
    await on(
      `/${factory("storefront")}/tasks/${id}?stage=1&events=all`,
      async (page) => {
        await page.setViewportSize({ width: 1332, height: 1600 });
        const stream = page.waitForResponse((answer) =>
          answer.url().endsWith("/api/live"),
        );
        await page.reload();
        await stream;
        await page.locator(".ofs-activity-row").first().waitFor();
        await settled(page);
        const parts =
          ".ofs-visit-head, .ofs-visit-card, .ofs-activity-head, .ofs-activity-row, .ofs-side-card";
        const was = await boxesOf(page, parts);
        const rows = await page.locator(".ofs-activity-row").count();
        expect(rows).toBeGreaterThan(3);
        expect(rows).toBeLessThan(100);
        appendCheck(served(), id);
        const added = page.locator(".ofs-activity-row", {
          hasText: "npm test -- made-up",
        });
        await added.waitFor({ timeout: 15_000 });
        await settled(page);
        expect(await page.locator(".ofs-activity-row").count()).toBe(rows + 1);
        // Everything that was on the screen is where it was; the new row is the last.
        const rowsNow = await boxesOf(page, ".ofs-activity-row");
        const newest = rowsNow.at(-1);
        expect(
          await page.locator(".ofs-activity-row").last().innerText(),
        ).toContain("npm test -- made-up");
        const now = await boxesOf(page, parts);
        expect(
          now.filter((box) => !(box.x === newest?.x && box.y === newest?.y)),
        ).toEqual(was);
        // Its output is asked for when a person asks, and is drawn as the text it is.
        await added.getByRole("button", { name: /Show output/ }).click();
        const text = added.locator("pre");
        await text.waitFor();
        expect(await text.innerText()).toContain(
          "<script>window.reached = true</script><img src=x",
        );
        expect(await added.locator("pre script, pre img").count()).toBe(0);
        expect(await page.evaluate("window.reached")).toBeUndefined();
        await page.screenshot({
          path: join(SHOTS, "next-task-visit-fixture.png"),
        });
      },
    );
  });
});

const section = servedSections();

describe("the kit parts of a visit, on the workbench", () => {
  it.each(["stage-open", "visit-head", "visit-card", "activity"])(
    "%s: every state is drawn, and axe finds nothing",
    async (id) => {
      await section(id, async (page) => {
        await settled(page);
        expect(await axeFinds(page)).toEqual([]);
        // No part is wider than the page, however long its text.
        expect(
          await page.evaluate<number>(
            "document.documentElement.scrollWidth - document.documentElement.clientWidth",
          ),
        ).toBe(0);
        // Nothing moves by itself.
        expect(
          await page.evaluate<number>("document.getAnimations().length"),
        ).toBe(0);
        // A text that would be markup is text here too.
        expect(await page.locator("pre script").count()).toBe(0);
        expect(await page.evaluate("window.reached")).toBeUndefined();
      });
    },
  );
});
