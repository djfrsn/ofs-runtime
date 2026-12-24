/**
 * Every section of the workbench in a real browser, under reduced motion: nothing moves by itself.
 * What moves without it (only the mark of what is live) is read on the visit `sections.test.ts`
 * makes of each section. Every test ends by checking that the server's policy was not violated.
 */
import { describe, expect, it } from "vitest";
import { SECTIONS } from "./sections.js";
import { servedSections } from "./support.js";

const onSection = servedSections({ onePage: true });

describe("what moves by itself", () => {
  it.each(SECTIONS)("$id: nothing under reduced motion", async ({ id }) => {
    await onSection(
      id,
      async (page) => {
        expect(
          await page.evaluate<unknown[]>(
            "document.getAnimations().map((a) => [a.animationName, a.effect.getComputedTiming().duration])",
          ),
        ).toEqual([]);
      },
      { reducedMotion: "reduce" },
    );
  });
});
