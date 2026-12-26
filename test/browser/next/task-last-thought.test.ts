// @module-tag ordinary
/**
 * The last thought a running stage quotes, in a real browser: two lines at the most, in light, in
 * dark and on a phone; nothing under it moves when it gets shorter; and by the keyboard alone the
 * conversation opens at that thought. Which thought it is: `app/src/pages/task/last-thought.test.tsx`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachLook, settled, style } from "./support.js";

const { on } = servedShell();

const QUOTE = ".ofs-last-thought";
const WORDS = ".ofs-last-thought-words";

const open = (state: string, body: (page: Page) => Promise<void>) =>
  on(`/workbench/shell?state=task/${state}`, async (page) => {
    await page.locator(QUOTE).waitFor();
    await settled(page);
    await body(page);
  });

const shoot = async (page: Page, name: string) => {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `next-last-thought-${name}.png`) });
};

const highOf = (page: Page, part: string) =>
  page
    .locator(part)
    .first()
    .evaluate((e) => e.getBoundingClientRect().height);

/**
 * The thought that was gone to has the focus, and its window shows it: from its beginning, or whole at
 * the end of what there is to scroll.
 */
const inSight = (page: Page) =>
  page.evaluate<boolean>(`(() => {
    const row = document.activeElement;
    if (!row.matches('.ofs-thought[data-now="true"]')) return false;
    const { top, bottom } = row.getBoundingClientRect();
    const area = row.closest('.ofs-window').getBoundingClientRect();
    return top >= area.top - 1 && bottom <= area.bottom + 1 && top < innerHeight - 100;
  })()`);

describe("the last thought of a running stage", () => {
  it.each([
    ["stage-thinks", "timeline", ".ofs-block"],
    ["visit-talk-thinks", "page", ".ofs-summary"],
  ])(
    "%s: is two lines in each look, and a shorter one moves nothing",
    async (state, name, around) => {
      await open(state, async (page) => {
        await inEachLook(page, async (look) => {
          await settled(page);
          const words = page.locator(WORDS);
          const line = Number.parseFloat(await style(words, "line-height"));
          expect(await highOf(page, WORDS)).toBeCloseTo(2 * line, 0);
          expect(
            await page.evaluate<number>(
              "document.documentElement.scrollWidth - document.documentElement.clientWidth",
            ),
          ).toBe(0);
          await page.locator(QUOTE).scrollIntoViewIfNeeded();
          await shoot(page, `${name}-${look}`);
          const block = `${around}:has(${QUOTE})`;
          const before = await highOf(page, block);
          const text = await words.evaluate((e) => {
            const was = e.textContent;
            e.firstChild!.nodeValue = "Short.";
            return was;
          });
          expect(await highOf(page, block)).toBe(before);
          await words.evaluate((e, was) => {
            e.firstChild!.nodeValue = was;
          }, text);
        });
      });
    },
  );

  it.each(["stage-thinks", "visit-talk-thinks"])(
    "%s: the keyboard alone opens the conversation at that thought",
    async (state) => {
      await open(state, async (page) => {
        await page.setViewportSize({ width: 1332, height: 900 });
        await page.locator(QUOTE).focus();
        await page.keyboard.press("Enter");
        await expect.poll(() => inSight(page)).toBe(true);
        await settled(page);
        expect(await inSight(page)).toBe(true);
        await shoot(page, `reached-from-${state}`);
      });
    },
  );
});
