/**
 * A visit of a task in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=task/<id>`), in light and in dark, where axe finds nothing; a stage
 * that opens in place and moves nothing above it; the address of one event; and over the fixture
 * home, that a new event comes at the end of the list without moving what is over it and that a
 * text loaded on demand is drawn as text. Every test ends by checking that the policy was not violated and that
 * every request was a GET (`shell-support.ts`).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { rootRunId } from "../../../src/exec/ids.js";
import { Store } from "../../../src/exec/store.js";
import { taskId } from "./fixture.js";
import { SHOTS, type Setup } from "../helpers.js";
import { inEachScheme, servedSections, settled } from "./support.js";
import { openActivity, servedShell } from "./shell-support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["stage-open", /Lifecycle worker\s+·/],
  [
    "visit",
    /Completed in 21m 5s[\s\S]*Conversation[\s\S]*2 passed[\s\S]*1 denied/,
  ],
  ["visit-review", /Approved[\s\S]*Criteria[\s\S]*Reviewer/],
  [
    "visit-running",
    /Running[\s\S]*Agent working[\s\S]*3 turns so far[\s\S]*1 of 2 failed[\s\S]*All allowed[\s\S]*115 events so far/,
  ],
  ["visit-long", /Completed in 27m 29s[\s\S]*2 passed[\s\S]*3 denied/],
  ["visit-filtered", /No event of this kind\./],
  ["visit-talk", /Implement the spec in docs\/specs\/push-opt-in\.md\./],
  ["visit-talk-running", /Running\s+npm test/],
  ["kind-results", /Results[\s\S]*Settings, Notifications/],
  ["kind-documents", /Documents[\s\S]*nightly-plan\.md/],
  ["kind-change", /Files[\s\S]*flags\.ts/],
  ["kind-review", /Changes requested[\s\S]*2 of 2 met[\s\S]*Other candidates/],
  ["kind-delivery", /Opened PR #132[\s\S]*CI checks[\s\S]*Description/],
  ["kind-command", /failed · exit 1 · 38s[\s\S]*Output/],
  ["kind-answer", /Ship by sam · waited 4m[\s\S]*Shown with the question/],
  [
    "kind-asked",
    /Completed in 6m[\s\S]*Documents[\s\S]*findings\.md[\s\S]*Go on by sam · waited 2m/,
  ],
  ["kind-conflict", /Conflict with main[\s\S]*3 files/],
  ["event", /7 tool calls[\s\S]*Denied/],
  ["event-middle", /Committed 3 files[\s\S]*21 tool calls/],
  ["event-call", /38 tool calls[\s\S]*git diff --stat/],
  ["event-runtime", /Runtime steps[\s\S]*Step\b|Runtime steps/],
  ["event-no-visit", /All events of this task/],
  ["event-missing", /This task has no event e-none/],
  ["events-all", /All events of this task[\s\S]*Stage\s+Review\s+ended/],
  ["visit-old-server", /Implement[\s\S]*Not available/],
  ["stage-open-old-server", /Lifecycle worker\s+·/],
  ["visit-long-names", /A stage with a name that does not fit/],
];

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

describe("every state of a visit of a task", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (state, words) => {
      await on(`/workbench/shell?state=task/${state}`, (page) =>
        inEachScheme(page, async (colorScheme) => {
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
            "[document.documentElement, ...document.querySelectorAll('main, .ofs-record-page, .ofs-stages, .ofs-visit-card, .ofs-talk, .ofs-summary, .ofs-activity')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
          // Nothing says "run" for a task; a stage runs.
          expect(await page.locator("main").innerText()).not.toMatch(
            /\b(?<!has )runs?\b(?! again)/,
          );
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
  it("opens under its row, moves nothing above it, and closed again leaves everything where it was", async () => {
    await at1332("stage-open", ".ofs-block", async (page) => {
      // The newest stage stays in the list when it is closed.
      const newest = page.locator(".ofs-stage-fold").last();
      const blocks = await page.locator(".ofs-block").count();
      const press = async (count: number) => {
        await newest.click();
        await expect.poll(() => page.locator(".ofs-block").count()).toBe(count);
        await settled(page);
      };
      await press(blocks - 1);
      const above = "main h1, .ofs-request, .ofs-stage-row";
      const was = await boxesOf(page, above);
      expect(was.length).toBeGreaterThan(2);
      await press(blocks);
      const now = await boxesOf(page, above);
      // The list is seen from its end: what is over the new block goes up with the list, as one.
      const [first] = was;
      const moved = (now[0]?.y ?? 0) - (first?.y ?? 0);
      expect(now.map(({ x, width, height }) => [x, width, height])).toEqual(
        was.map(({ x, width, height }) => [x, width, height]),
      );
      expect(moved).toBe(0);
      await press(blocks - 1);
      expect(await boxesOf(page, above)).toEqual(was);
    });
  });

  it("its block, and the line of how long the stage worked, lead to the stage's own page", async () => {
    await at1332("stage-open", ".ofs-block", async (page) => {
      expect(
        await page
          .getByRole("link", { name: "Worked for 21m 5s" })
          .getAttribute("href"),
      ).toMatch(/\?stage=4$/);
      await page.getByRole("link", { name: "Open Implement" }).first().click();
      await page.locator(".ofs-visit-main").waitFor();
      expect(await page.locator(".ofs-visit-head").innerText()).not.toMatch(
        /visit \d/,
      );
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
          await page.locator("#call-5-7").getAttribute("aria-current"),
        ).toBe("true");
      },
      600,
    );
  });
});

describe("a text loaded on demand", () => {
  it("the stored event of the made-up check is text: what would be markup is read, and does nothing", async () => {
    await at1332("visit", ".ofs-visit-card", async (page) => {
      await openActivity(page);
      // The check lies in the middle of the visit, which a person opens.
      await page.getByRole("button", { name: /^Load 19 more/ }).click();
      const row = page.locator("#event-e-check1");
      await row.waitFor();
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
  it("a new event comes by itself at the end of the list and moves nothing over it, and its output, asked for, is text", async () => {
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
        await openActivity(page);
        await page.locator(".ofs-activity-row").first().waitFor();
        await settled(page);
        // What is over the newest rows: the page's parts, how the list began, and its middle.
        const parts =
          ".ofs-visit-head, .ofs-visit-card, .ofs-activity-head, .ofs-activity-rows > li:nth-child(-n+3), .ofs-side-card";
        const was = await boxesOf(page, parts);
        const rows = await page.locator(".ofs-activity-row").count();
        expect(rows).toBeGreaterThan(3);
        expect(rows).toBeLessThan(100);
        const hidden = async () =>
          Number(
            /Load (\d+) more/.exec(
              await page.locator(".ofs-middle-hidden").innerText(),
            )?.[1],
          );
        const before = await hidden();
        const [end] = await boxesOf(page, ".ofs-list-end");
        appendCheck(served(), id);
        const added = page.locator(".ofs-activity-row", {
          hasText: "npm test -- made-up",
        });
        await added.waitFor({ timeout: 15_000 });
        await settled(page);
        // The end of the list was looked at: the new row came by itself and is the last. The
        // oldest of the newest rows went behind the middle, so the list is as long as it was.
        expect(
          await page.locator(".ofs-activity-row").last().innerText(),
        ).toContain("npm test -- made-up");
        expect(await page.locator(".ofs-activity-row").count()).toBe(rows);
        expect(await hidden()).toBe(before + 1);
        expect(await boxesOf(page, parts)).toEqual(was);
        expect(await boxesOf(page, ".ofs-list-end")).toEqual([end]);
        expect(await page.locator(".ofs-latest").count()).toBe(0);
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
  it.each([
    "stage-open",
    "visit-head",
    "visit-card",
    "talk",
    "stage-summary",
    "activity",
  ])("%s: every state is drawn, and axe finds nothing", async (id) => {
    await section(id, async (page) => {
      await settled(page);
      expect(await axeFinds(page)).toEqual([]);
      // No part is wider than the page, however long its text.
      expect(
        await page.evaluate<number>(
          "document.documentElement.scrollWidth - document.documentElement.clientWidth",
        ),
      ).toBe(0);
      // Nothing moves by itself but the mark of what is live.
      expect(
        await page.evaluate<number>(
          "document.getAnimations().filter((a) => !a.effect?.target?.matches('.kit-live')).length",
        ),
      ).toBe(0);
      // A text that would be markup is text here too.
      expect(await page.locator("pre script").count()).toBe(0);
      expect(await page.evaluate("window.reached")).toBeUndefined();
    });
  });
});
