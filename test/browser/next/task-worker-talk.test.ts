// @module-tag ordinary
/**
 * The conversation of an agent in a task's timeline, in a real browser: its height and what it
 * leaves in place, how it follows its newest entry and stays with who scrolled up, the page it can
 * fill, a phone, and all of it by the keyboard alone. Pictures of each go to
 * `test-output/ui-screenshots`. Which line opens which, and what the address says:
 * `app/src/pages/task/worker-talk.test.tsx`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { ConversationResponse } from "../../../src/ui/server/api/conversation-types.js";
import { SHOTS } from "../helpers.js";
import { appendError, taskId, whileRuntimeRuns } from "./fixture.js";
import { servedShell } from "./shell-support.js";
import { expectRing, inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

const WIDE = { width: 1280, height: 860 };
const PHONE = { width: 360, height: 740 };
/** What a finger can hit. */
const HAND = 44;
const MOST = 480;

const FIRST = "Lifecycle worker : conversation of Implement, 3 turns";
const SECOND = "Lifecycle worker : conversation of Implement, visit 2, 3 turns";

/** The task that was sent back to a stage, at this place, in a browser of this size. */
const at = (
  size: { width: number; height: number },
  body: (page: Page) => Promise<void>,
  state = "stage-thinks",
) =>
  on(`/workbench/shell?state=task/${state}`, async (page) => {
    await page.setViewportSize(size);
    await page.locator(".ofs-worker-talk-row").first().waitFor();
    await settled(page);
    await body(page);
  });

const line = (page: Page, name: string | RegExp = SECOND) =>
  page.getByRole("button", { name });
const talk = (page: Page) =>
  page.locator(".ofs-worker-talk-area .ofs-window").last();
const fill = (page: Page) =>
  page.getByRole("button", { name: "Fill the page" }).last();

const box = async (part: Locator) => {
  const found = await part.boundingBox();
  if (found === null) throw new Error("not drawn");
  return found;
};
const hasFocus = (part: Locator) =>
  part.evaluate((e) => e === e.ownerDocument.activeElement);
const topOf = (part: Locator) => part.evaluate((e) => Math.round(e.scrollTop));
/** How far a window is from its end, in pixels. */
const left = (part: Locator) =>
  part.evaluate((e) =>
    Math.round(e.scrollHeight - e.scrollTop - e.clientHeight),
  );
const sideways = (page: Page) =>
  page.evaluate<string[]>(
    "[document.documentElement, ...document.querySelectorAll('main, .ofs-window')].filter((one) => one.scrollWidth > one.clientWidth).map((one) => one.className)",
  );

async function shoot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  await inEachScheme(page, async (scheme) => {
    await settled(page);
    await page.screenshot({
      path: join(SHOTS, `next-worker-talk-${name}-${scheme}.png`),
    });
    await page.evaluate(AXE);
    expect(
      await page.evaluate<string[]>(
        "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
      ),
    ).toEqual([]);
  });
}

const RUNNING = /^Implementer ?: conversation of Implement, 1 turn$/;

/** The answer of the server about a running turn that thought, and called a tool after it, so often. */
function thinking(turns: ConversationResponse, count: number) {
  const [one] = turns.turns;
  if (one === undefined) throw new Error("the fixture has no turn");
  const { seq, startedAt } = one.turn;
  const ended = { at: startedAt, endedAt: startedAt };
  const entries = Array.from({ length: count }, (_, n) => [
    {
      type: "thinking",
      ...ended,
      newest: `Thought ${n + 1} is about the index.`,
    },
    {
      type: "call",
      n: n + 1,
      call: {
        turn: seq,
        n: n + 1,
        kind: "read",
        title: `Read src/file-${n + 1}.ts`,
        status: "completed",
        ...ended,
      },
    },
  ]);
  return {
    turns: [{ turn: { ...one.turn, running: true }, entries: entries.flat() }],
  };
}

/** The running task of the fixture home, whose agent goes on by so many steps at each `more`, with a new row in the timeline. */
async function onThinking(
  body: (page: Page, more: (by: number) => void) => Promise<void>,
) {
  let count = 40;
  await whileRuntimeRuns(served(), () =>
    on(
      `/${factory("storefront")}/tasks/${taskId(served(), "running")}`,
      async (page) => {
        await line(page, RUNNING).waitFor();
        await settled(page);
        await body(page, (by) => {
          count += by;
          appendError(served(), taskId(served(), "running"), "a new row");
        });
      },
      {
        before: async (page) => {
          await page.route("**/visit/*/conversation", async (route) => {
            const response = await route.fetch();
            const turns: ConversationResponse = await response.json();
            await route.fulfill({ response, json: thinking(turns, count) });
          });
        },
      },
    ),
  );
}

describe("the conversation under a worker's line", () => {
  it("opens by the keyboard alone, right under the line, which keeps the focus (AC6)", async () => {
    await at(WIDE, async (page) => {
      const row = line(page, /: conversation of/);
      for (const key of ["Enter", "Space"]) {
        await row.focus();
        await page.keyboard.press(key);
        await talk(page).waitFor();
        await settled(page);
        expect(await hasFocus(row)).toBe(true);
        expect(await row.getAttribute("aria-expanded")).toBe("true");
        const under = await box(row);
        const area = await box(talk(page));
        expect(area.y).toBeGreaterThanOrEqual(under.y + under.height);
        await page.keyboard.press(key);
        await expect.poll(() => talk(page).count()).toBe(0);
        expect(await hasFocus(row)).toBe(true);
        await settled(page);
        // It was scrolled past to the newest: it is in the timeline's window again.
        const list = await box(page.locator(".ofs-window").first());
        expect((await box(row)).y).toBeGreaterThanOrEqual(list.y);
      }
      await expectRing(row, page);
      await shoot(page, "closed");
    });
  });

  it("is never higher than 480 px or 60 percent of the window, and scrolls inside it (AC1)", async () => {
    for (const height of [860, 600])
      await at({ width: 1280, height }, async (page) => {
        await line(page, /: conversation of/).click();
        await talk(page).waitFor();
        await settled(page);
        const area = await box(talk(page));
        const most = Math.min(MOST, height * 0.6);
        expect(area.height).toBeLessThanOrEqual(most + 1);
        expect(
          await talk(page).evaluate((e) => e.scrollHeight),
        ).toBeGreaterThan(area.height);
        // All of it is in sight.
        expect(area.y).toBeGreaterThanOrEqual(0);
        expect(area.y + area.height).toBeLessThanOrEqual(height);
        // It begins at its newest, for its stage is at work.
        expect(await left(talk(page))).toBeLessThanOrEqual(1);
        if (height === 860) await shoot(page, "open");
      });
  });

  it("of a stage that has ended begins at its beginning, beside one at work that is open too (AC4, AC5)", async () => {
    await at(
      WIDE,
      async (page) => {
        expect(await line(page, FIRST).getAttribute("aria-expanded")).toBe(
          "true",
        );
        expect(await line(page).getAttribute("aria-expanded")).toBe("true");
        const windows = page.locator(".ofs-worker-talk-area .ofs-window");
        expect(await windows.count()).toBe(2);
        expect(await topOf(windows.first())).toBe(0);
        expect(await left(windows.last())).toBeLessThanOrEqual(1);
        // The address named them: the first of the two is in sight.
        const seen = await box(line(page, FIRST));
        expect(seen.y).toBeGreaterThan(0);
        expect(seen.y).toBeLessThan(WIDE.height);
        await shoot(page, "two");
      },
      "timeline-talks",
    );
  });

  it("follows the newest, and stays with who scrolled up and says how many are new (AC3)", async () => {
    await onThinking(async (page, more) => {
      await line(page, RUNNING).click();
      await page.getByText("Thought 40 is").waitFor();
      await settled(page);
      const area = talk(page);
      expect(await left(area)).toBeLessThanOrEqual(1);
      more(1);
      await page.getByText("Thought 41 is").waitFor();
      await settled(page);
      expect(await left(area)).toBeLessThanOrEqual(1);
      const newest = page.locator(".ofs-worker-talk-area .ofs-window-newest");
      expect(await newest.count()).toBe(0);
      await area.hover();
      await page.mouse.wheel(0, -400);
      await settled(page);
      const was = await topOf(area);
      more(1);
      await expect
        .poll(() => newest.textContent())
        .toBe("2 new: go to the newest");
      await settled(page);
      expect(await topOf(area)).toBe(was);
      // The timeline has such a button too, and it covers nothing of this one.
      const mine = await box(newest);
      const others = page.locator('.ofs-window-newest[data-beside="true"]');
      for (const other of await others.all())
        expect((await box(other)).x).toBeGreaterThan(mine.x + mine.width);
      await shoot(page, "two-new");
      await newest.click();
      await expect.poll(() => left(area)).toBeLessThanOrEqual(1);
      await expect.poll(() => newest.count()).toBe(0);
      await page.getByText("Thought 42 is").waitFor();
    });
  });

  it("is not moved by rows that come to the timeline while it is read", async () => {
    await onThinking(async (page, more) => {
      const row = line(page, RUNNING);
      await row.click();
      await page.getByText("Thought 40 is").waitFor();
      await settled(page);
      const was = await box(row);
      for (const by of [1, 2, 3]) {
        more(by);
        await page
          .getByText(`Thought ${40 + (by * (by + 1)) / 2} is`)
          .waitFor();
        await settled(page);
        expect((await box(row)).y).toBe(was.y);
      }
    });
  });
});

describe("a conversation that fills the page", () => {
  it("is all there is, by the keyboard too, and Escape and the close icon go back with the focus on the icon", async () => {
    await at(WIDE, async (page) => {
      const row = line(page, /: conversation of/);
      await row.focus();
      await page.keyboard.press("Enter");
      await talk(page).waitFor();
      await settled(page);
      await page.keyboard.press("Tab");
      expect(await hasFocus(fill(page))).toBe(true);
      // Read on from the middle of it.
      await talk(page).evaluate((e) => e.scrollTo(0, 120));
      await settled(page);
      const place = await box(row);
      for (const back of ["Escape", "close"] as const) {
        await fill(page).focus();
        await page.keyboard.press("Enter");
        const page2 = page.getByRole("dialog");
        await page2.getByRole("button", { name: "Back to the task" }).waitFor();
        await settled(page);
        expect(await box(page2)).toEqual({ x: 0, y: 0, ...WIDE });
        if (back === "Escape") {
          expect(await topOf(talk(page))).toBe(120);
          await shoot(page, "full");
          await page.keyboard.press("Escape");
        } else
          await page2.getByRole("button", { name: "Back to the task" }).click();
        await expect.poll(() => hasFocus(fill(page))).toBe(true);
        await settled(page);
        expect(await topOf(talk(page))).toBe(120);
        expect((await box(row)).y).toBe(place.y);
        expect(await row.getAttribute("aria-expanded")).toBe("true");
      }
    });
  });
});

describe("on a phone", () => {
  it("the line, the arrow and the icon are as high as a finger needs, and nothing scrolls sideways", async () => {
    await at(PHONE, async (page) => {
      const row = line(page, /: conversation of/);
      expect((await box(row)).height).toBeGreaterThanOrEqual(HAND);
      expect(await sideways(page)).toEqual([]);
      await shoot(page, "phone-closed");
      await row.click();
      await talk(page).waitFor();
      await settled(page);
      expect((await box(fill(page))).height).toBeGreaterThanOrEqual(HAND);
      expect((await box(talk(page))).height).toBeLessThanOrEqual(
        PHONE.height * 0.6 + 1,
      );
      expect(await sideways(page)).toEqual([]);
      await shoot(page, "phone-open");
      await fill(page).click();
      await page.getByRole("dialog").waitFor();
      await settled(page);
      expect(await sideways(page)).toEqual([]);
      await shoot(page, "phone-full");
    });
  });
});
