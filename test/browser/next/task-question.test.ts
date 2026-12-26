/**
 * What a task asks a person, on its page in a real browser: it stands in the place of the message
 * box with its answers in sight, a row that opens makes it no higher than half of the window, a
 * phone and a keyboard are enough to answer it, and its colours can be read in every built-in
 * theme. What it says and sends: `app/src/pages/task/question.test.tsx` and `answer.test.tsx`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { contrast } from "../../../app/src/theme/contrast.js";
import { SHOTS } from "../helpers.js";
import { boxOf, servedShell } from "./shell-support.js";
import { expectRing, settled } from "./support.js";

const { on } = servedShell();

/** The built-in themes, as the sheet names them: the default is what holds without one. */
const THEMES = [
  "default",
  ...Array.from(
    readFileSync(
      join(import.meta.dirname, "../../../app/src/styles/tokens/themes.css"),
      "utf8",
    ).matchAll(/^\[data-theme="([\w-]+)"\] \{$/gm),
    ([, id = ""]) => id,
  ),
];

const BOX = ".ofs-question:not([hidden])";
const ROWS = `${BOX} .ofs-question-rows`;
const DESK = { width: 1332, height: 900 };
const LOW = { width: 1280, height: 640 };
const PHONE = { width: 390, height: 844 };

const at = (
  state: string,
  size: { width: number; height: number },
  body: (page: Page) => Promise<void>,
) =>
  on(`/workbench/shell?state=task/${state}`, async (page) => {
    await page.setViewportSize(size);
    await page.locator(BOX).waitFor();
    await settled(page);
    await body(page);
  });

const answers = (page: Page) =>
  page.locator(`${BOX} .ofs-question-answers .kit-button`);

/** The question and every one of its answers are whole in the window as it is scrolled. */
async function expectInSight(page: Page, { height }: { height: number }) {
  const head = await boxOf(page, `${BOX} .ofs-question-head`);
  expect(head.y).toBeGreaterThanOrEqual(0);
  const all = await answers(page).all();
  expect(all.length).toBeGreaterThan(0);
  for (const one of all) {
    const box = await one.boundingBox();
    expect(box?.y).toBeGreaterThan(head.y + head.height);
    expect((box?.y ?? height) + (box?.height ?? 0)).toBeLessThanOrEqual(height);
  }
}

describe("where it stands in a high window", () => {
  it.each([
    { width: 1220, height: 1300 },
    { width: 2000, height: 1300 },
  ])(
    "AC1: under a timeline of one stage it stands right under the rows, $width wide",
    async (size) => {
      await at("waiting", size, async (page) => {
        const gap = async () => {
          const rows = await boxOf(page, ".ofs-window-list");
          return (await boxOf(page, BOX)).y - (rows.y + rows.height);
        };
        expect(await gap()).toBeGreaterThan(0);
        expect(await gap()).toBeLessThan(40);
        // It goes down with the rows that open over it, and back.
        const was = (await boxOf(page, BOX)).y;
        const earlier = page.getByRole("button", { name: /earlier stages$/ });
        await earlier.click();
        await expect
          .poll(async () => (await boxOf(page, BOX)).y)
          .toBeGreaterThan(was);
        expect(await gap()).toBeLessThan(40);
        await earlier.click();
        await expect.poll(async () => (await boxOf(page, BOX)).y).toBe(was);
      });
    },
  );
});

describe("what a task asks", () => {
  it.each([
    "question-ship",
    "question-plan",
    "question-parts",
    "waiting-decision",
    "failed",
    "at-checkpoint",
  ])(
    "%s: the question and its answers are in sight as the page opens, and no message box is beside them",
    async (state) => {
      for (const size of [DESK, LOW, PHONE])
        await at(state, size, async (page) => {
          await expectInSight(page, size);
          expect(await page.locator(".ofs-composer").count()).toBe(0);
          const { height } = await boxOf(page, BOX);
          expect(height).toBeLessThanOrEqual(size.height / 2);
        });
    },
  );

  it("a row that opens makes the box at most half of the window, the answers stay where they are, and the rest scrolls", async () => {
    await at("question-ship", DESK, async (page) => {
      const closed = await page.locator(`${ROWS} > *`).count();
      expect(closed).toBeGreaterThanOrEqual(6);
      const was = await boxOf(page, BOX);
      const answer = await answers(page).last().boundingBox();
      for (const name of ["Review", "JSON"])
        await page
          .locator(BOX)
          .getByRole("button", { name, exact: true })
          .click();
      await settled(page);
      const { height } = await boxOf(page, BOX);
      expect(height).toBeGreaterThan(was.height);
      expect(height).toBeLessThanOrEqual(DESK.height / 2);
      expect(await answers(page).last().boundingBox()).toEqual(answer);
      expect(
        await page.evaluate<number>(
          `(() => { const e = document.querySelector('${ROWS}'); return e.scrollHeight - e.clientHeight; })()`,
        ),
      ).toBeGreaterThan(0);
      // What was opened last is what is seen.
      const rows = await boxOf(page, ROWS);
      const json = await page.locator(`${BOX} pre`).boundingBox();
      expect(json?.y).toBeGreaterThanOrEqual(rows.y);
      expect(json?.y).toBeLessThan(rows.y + rows.height);
    });
  });

  it("on a phone the note has its own line, and the answers are side by side and as high as a thumb needs", async () => {
    await at("answer-taken", PHONE, async (page) => {
      const note = page.locator(`${BOX} .ofs-question-note`);
      const words = await note.boundingBox();
      const [left, right] = await Promise.all(
        [answers(page).first(), answers(page).last()].map((one) =>
          one.boundingBox(),
        ),
      );
      expect(left?.y).toBe(right?.y);
      expect(left?.y).toBeGreaterThan((words?.y ?? 0) + (words?.height ?? 0));
      expect(left?.height).toBeGreaterThanOrEqual(44);
      expect(Math.round(left?.width ?? 0)).toBe(Math.round(right?.width ?? 1));
      await answers(page).last().click();
      await page.locator(BOX).waitFor({ state: "detached" });
      await page.getByRole("textbox", { name: /^Message to/ }).waitFor();
    });
  });

  it("the keyboard alone opens a row, writes the note and gives the answer, with the focus always drawn", async () => {
    await at("answer-taken", DESK, async (page) => {
      const row = page
        .locator(BOX)
        .getByRole("button", { name: "Context", exact: true });
      await row.focus();
      await page.keyboard.press("Enter");
      expect(await row.getAttribute("aria-expanded")).toBe("true");
      const focused = page.locator(":focus");
      const isOn = (part: string) =>
        focused.evaluate(
          (element, selector): boolean => element.matches(selector),
          part,
        );
      for (let i = 0; i < 12 && !(await isOn("textarea")); i++)
        await page.keyboard.press("Tab");
      await page.keyboard.type("looks right");
      // The answers follow the note, the main one last.
      const names: string[] = [];
      for (let i = 0; i < 2; i++) {
        await page.keyboard.press("Tab");
        await settled(page);
        await expectRing(focused, page);
        names.push(await focused.innerText());
      }
      expect(names).toEqual(["Reject", "Approve"]);
      await page.keyboard.press("Enter");
      await page.locator(BOX).waitFor({ state: "detached" });
      await page.getByRole("textbox", { name: /^Message to/ }).waitFor();
    });
  });

  it.each([
    ["waiting", "ask"],
    ["failed", "fail"],
    ["at-checkpoint", "stop"],
  ])(
    "%s: its head is read at 4.5:1 or more in every built-in theme, in light and in dark",
    async (state, tone) => {
      await at(state, DESK, async (page) => {
        mkdirSync(SHOTS, { recursive: true });
        expect(THEMES.length).toBeGreaterThan(5);
        for (const theme of THEMES)
          for (const mode of ["light", "dark"]) {
            await page.evaluate(
              `Object.assign(document.documentElement.dataset, ${JSON.stringify({ theme, mode })})`,
            );
            await settled(page);
            const read = await page.evaluate<[on: string, ink: string][]>(
              `(() => {
                const hex = (colour) => '#' + colour.match(/\\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
                const of = (part, property) => hex(getComputedStyle(document.querySelector('${BOX} .ofs-question-head' + part))[property]);
                const fill = of('', 'backgroundColor');
                return [[fill, of(' > h2', 'color')], [fill, of(' > .ofs-question-when', 'color')]];
              })()`,
            );
            for (const [surface, ink] of read)
              expect(
                contrast(surface, ink),
                `${tone} in ${theme}, ${mode}: ${ink} on ${surface}`,
              ).toBeGreaterThanOrEqual(4.5);
            await page.locator(BOX).screenshot({
              path: join(SHOTS, `next-question-${tone}-${theme}-${mode}.png`),
            });
          }
      });
    },
  );
});

describe("two gates that wait", () => {
  it("the keyboard goes on from the gate it steps to, whose box takes the focus and is drawn with it", async () => {
    await at("waiting-two", DESK, async (page) => {
      const next = page
        .locator(BOX)
        .getByRole("button", { name: "The next one" });
      await next.focus();
      await page.keyboard.press("Enter");
      await settled(page);
      const focused = page.locator(":focus");
      expect(await focused.getAttribute("aria-label")).toBe(
        "Human gate: docs, after Review",
      );
      await expectRing(focused, page);
      await page.locator("main").screenshot({
        path: join(SHOTS, "next-question-stepped.png"),
      });
      await page.keyboard.press("Tab");
      expect(await focused.getAttribute("aria-label")).toBe("The one before");
    });
  });
});
