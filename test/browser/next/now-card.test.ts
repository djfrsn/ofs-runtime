// @module-tag ordinary
// @walks sections
/**
 * The card a row of the Tasks list has under the pointer, in a real browser: every state of it as
 * wide as the others and as high as its lines, and filled only where it waits on the reader. Each state is written
 * as a picture to `test-output/ui-screenshots`, in light and in dark, to be held against the design.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { EACH_NOW, LONG_NOW } from "../../../app/src/kit/now-samples.js";
import { SHOTS } from "../helpers.js";
import { colour, inEachScheme, servedSections, state } from "./support.js";

const on = servedSections({ onePage: true });
mkdirSync(SHOTS, { recursive: true });

const EACH = "each state, as a card";
const LONG = "long text, as a card";

interface Drawn {
  readonly state: string;
  readonly width: number;
  /** The room over its first line and under its last one, its border with it. */
  readonly room: readonly number[];
  /** An element of it that has no words and still takes height. */
  readonly empty: boolean;
  readonly ground: string;
  /** Every line of it ends inside it, and stands on one line; a question may have two. */
  readonly holds: boolean;
}

const cardsOf = (page: Page, name: string) =>
  page.evaluate<Drawn[]>(
    `[...document.querySelectorAll('[data-surface="window"] > [aria-label="${name}"] .ofs-now-card')].map((card) => {
      const { top, right, bottom, width } = card.getBoundingClientRect();
      const most = card.dataset.tone === "you" ? 41 : 19;
      const lines = [...card.children].map((line) => line.getBoundingClientRect());
      return {
        state: card.querySelector("b").textContent,
        width,
        room: [lines[0].top - top, bottom - lines.at(-1).bottom],
        empty: [...card.children].some((line) => line.textContent.trim() === ""),
        ground: getComputedStyle(card).backgroundColor,
        holds: lines.every((line) => line.right <= right && line.bottom <= bottom && line.height <= most),
      };
    })`,
  );

describe("the card of what happens now", () => {
  it.each([
    [EACH, EACH_NOW],
    [LONG, LONG_NOW],
  ])(
    "is as high as its lines, and none of them wraps: %s",
    async (name, words) => {
      await on("now", async (page) => {
        const cards = await cardsOf(page, name);
        // Every one the workbench lists is drawn, and one that is added there is held to this too.
        expect(cards.map((card) => card.state)).toEqual(
          words.map((each) => each.state),
        );
        expect([...new Set(cards.map(({ width }) => width))]).toEqual([320]);
        // The card's own room, whether it has one line or three.
        expect(
          cards.filter(({ room }) => room.some((at) => at !== 11)),
        ).toEqual([]);
        expect(cards.filter(({ empty }) => empty)).toEqual([]);
        expect(cards.filter(({ holds }) => !holds)).toEqual([]);
      });
    },
  );

  it("is filled where it waits on the reader and nowhere else, in light and in dark", async () => {
    await on("now", async (page) => {
      await page.setViewportSize({ width: 1100, height: 1400 });
      await inEachScheme(page, async (scheme) => {
        const plain = await colour(page, "surface-card");
        const filled = (await cardsOf(page, EACH)).filter(
          ({ ground }) => ground !== plain,
        );
        expect(filled.map((card) => card.state)).toEqual(["Waiting on you"]);
        for (const [name, file] of [
          [EACH, "cards"],
          ["each state, on a line", "lines"],
        ] as const)
          await state(page, name, "window").screenshot({
            path: join(SHOTS, `next-now-${file}-${scheme}.png`),
          });
      });
    });
  });

  it("the marks of who started a task are drawn, in light and in dark", async () => {
    await on("start-mark", async (page) => {
      await inEachScheme(page, async (scheme) => {
        const chips = state(page, "chips", "window");
        expect(await chips.locator("[data-start]").count()).toBe(9);
        await chips.screenshot({
          path: join(SHOTS, `next-start-marks-${scheme}.png`),
        });
      });
    });
  });
});
