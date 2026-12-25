/**
 * The arrow of what opens in place, in a real browser: right while it is closed, down while it is
 * open, by a quarter turn, or at once under reduced motion; and the arrow of what opens a menu or
 * a list over the page, which points down. Each part is opened and closed on its section of the
 * workbench, and a picture of both is kept. Every test ends by checking that the server's policy
 * was not violated.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { pointsOf } from "./arrow-support.js";
import {
  inEachScheme,
  inState,
  movesOf,
  servedSections,
  settled,
  state,
} from "./support.js";

const onSection = servedSections();

/** What opens in place: its section, a state it is closed in, what is pressed, and its arrow. */
const IN_PLACE = [
  ["criteria", "line that opens", ".ofs-acceptance-opener button"],
  [
    "pull-checks",
    "a check in each state, and the description",
    ".ofs-line-fold-line > button",
  ],
  ["line-fold", "Closed", ".ofs-line-fold-line > button"],
  ["review-round", "changes requested, closed", ".ofs-round-card button"],
  ["stage-open", "closed", ".ofs-stage-workers button"],
  ["stage-body", "a command, and one that waits", ".ofs-body-more button"],
  ["no-person", "Kept closed: folded", ".ofs-noperson-head"],
  [
    "commit-menu",
    "rows: a local one, its details, one of no known size, one pushed",
    ".ofs-commit",
  ],
] as const;

/** A list in one line has its arrow first, and the head of the no-person window last. */
const arrowOf = (opener: Locator, part: string) => {
  const icons = opener.locator(".kit-icon");
  return part === ".ofs-noperson-head" ? icons.last() : icons.first();
};

describe("the arrow of what opens in place", () => {
  it.each(IN_PLACE)(
    "%s, %s: right, down when it is opened, and right again",
    async (id, name, part) => {
      await onSection(id, async (page) => {
        mkdirSync(SHOTS, { recursive: true });
        const drawn = state(page, name);
        const opener = drawn.locator(part).first();
        const arrow = arrowOf(opener, part);
        const shot = (at: string) =>
          inEachScheme(page, async (scheme) => {
            await settled(page);
            await drawn.screenshot({
              path: join(
                SHOTS,
                `next-arrow-${part.replaceAll(/\W+/g, "")}-${at}-${scheme}.png`,
              ),
            });
          });
        expect(await pointsOf(arrow)).toBe("right");
        await shot("closed");
        const moves = await movesOf(page, `${inState(name, part)}.click()`);
        expect(
          moves
            .filter(({ what }) => what === "rotate")
            .map(({ duration, ended }) => ({ duration, ended })),
        ).toEqual([{ duration: 160, ended: true }]);
        expect(await pointsOf(arrow)).toBe("down");
        await shot("open");
        await opener.click();
        await settled(page);
        expect(await pointsOf(arrow)).toBe("right");
      });
    },
  );

  it.each(IN_PLACE)(
    "%s, %s: it does not turn under reduced motion",
    async (id, name, part) => {
      await onSection(
        id,
        async (page) => {
          const arrow = arrowOf(state(page, name).locator(part).first(), part);
          expect(await pointsOf(arrow)).toBe("right");
          expect(await movesOf(page, `${inState(name, part)}.click()`)).toEqual(
            [],
          );
          expect(await pointsOf(arrow)).toBe("down");
        },
        { reducedMotion: "reduce" },
      );
    },
  );
});

describe("the arrow of what opens over the page", () => {
  it.each([
    ["list-bar", "bar, narrowed", "button[aria-haspopup] .kit-icon"],
    ["composer", "pick, not known", "button .kit-icon"],
  ])("%s, %s: down", async (id, name, part) => {
    await onSection(id, async (page) => {
      const arrow = state(page, name).locator(part).last();
      expect(await pointsOf(arrow)).toBe("down");
    });
  });
});
