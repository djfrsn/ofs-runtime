/**
 * Sections of the workbench in light: what `every-state.ts` checks in either scheme, and on the
 * same visit, at rest: each control is large enough to hit, and only what is live moves by itself
 * (`sections-moves.test.ts` holds that nothing does under reduced motion). Two files of tests run
 * it, each on half of the sections (`sections.test.ts`, `sections-second.test.ts`).
 */
import { expect } from "vitest";
import { everyState } from "./every-state.js";
import type { DrawnSection } from "./sections.js";
import type { servedSections } from "./support.js";

/** Everything that moves by itself, as the page has it. */
const MOVING = `document.getAnimations().map((a) => [
  a.animationName,
  a.effect.getComputedTiming().duration,
  a.effect.getKeyframes()[0].easing,
  a.effect.target.matches('.kit-live[data-state=run]'),
])`;

/** The tests of each of `sections` in light, on what `servedSections` gave the file. */
export function everyStateInLight(
  onSection: ReturnType<typeof servedSections>,
  sections: readonly DrawnSection[],
): void {
  /** How many marks of something live the section shows, by section: counted as the page appears. */
  const liveMarks = new Map<string, number>();

  everyState(onSection, "light", sections, {
    says: ", each control is at least 28 pixels, and only the mark of what is live moves, with the steady pulse",
    first: async (page, { id, live: expected = false }) => {
      const live = await page.evaluate<number>(
        "[...document.querySelectorAll('.kit-live')].filter((e) => e.checkVisibility({ visibilityProperty: true })).length",
      );
      expect(live > 0).toBe(expected);
      liveMarks.set(id, live);
    },
    atRest: async (page, { id }) => {
      // Also the controls a Tab does not stop at. What rises into place is moved by a transform,
      // and the box of what is moved is a fraction of a pixel off its size (27.99994 for 28)
      // until it has come to rest. A control that is there on a phone alone has no box here.
      const small = await page.evaluate<string[]>(
        `[...document.querySelectorAll('.bench-component :is(button, input:not([aria-hidden=true]), textarea, [role=option])')]
          .filter((e) => e.checkVisibility())
          .map((e) => ({ e, box: (e.closest('label') ?? e).getBoundingClientRect() }))
          .filter(({ box }) => box.width < 28 || box.height < 28).map(({ e }) => e.outerHTML)`,
      );
      expect(small, id).toEqual([]);
      // A chart is drawn first; once that is over only the pulses are left.
      expect(await page.evaluate<unknown[]>(MOVING)).toEqual(
        Array.from({ length: liveMarks.get(id) ?? 0 }, () => [
          "ofs-pulse",
          1200,
          "cubic-bezier(0.45, 0, 0.55, 1)",
          true,
        ]),
      );
    },
  });
}
