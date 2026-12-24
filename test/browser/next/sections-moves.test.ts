/**
 * Every section of the workbench in a real browser: only what is live moves by itself, and nothing
 * does under reduced motion. Every test ends by checking that the server's policy was not violated.
 */
import { describe, expect, it } from "vitest";
import { SECTIONS } from "./sections.js";
import { servedSections, settled } from "./support.js";

const onSection = servedSections();

describe("what moves by itself", () => {
  it.each(SECTIONS)(
    "$id: only the mark of what is live, with the steady pulse, and nothing under reduced motion",
    async ({ id, live: expected = false }) => {
      const read = `document.getAnimations().map((a) => [
        a.animationName,
        a.effect.getComputedTiming().duration,
        a.effect.getKeyframes()[0].easing,
        a.effect.target.matches('.kit-live[data-state=run]'),
      ])`;
      await onSection(id, async (page) => {
        const live = await page.evaluate<number>(
          "[...document.querySelectorAll('.kit-live')].filter((e) => e.checkVisibility({ visibilityProperty: true })).length",
        );
        expect(live > 0).toBe(expected);
        // A chart is drawn first; once that is over only the pulses are left.
        await settled(page);
        expect(await page.evaluate<unknown[]>(read)).toEqual(
          Array.from({ length: live }, () => [
            "ofs-pulse",
            1200,
            "cubic-bezier(0.45, 0, 0.55, 1)",
            true,
          ]),
        );
      });
      await onSection(
        id,
        async (page) => {
          expect(await page.evaluate<unknown[]>(read)).toEqual([]);
        },
        { reducedMotion: "reduce" },
      );
    },
  );
});
