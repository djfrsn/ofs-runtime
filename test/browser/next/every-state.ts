/**
 * Every section of the workbench (`/workbench?section=<id>`), in light and then in dark on one
 * visit: every state of every component of the kit is there on each of its surfaces, axe finds
 * nothing, and nothing is wider than the page. In light, at rest, also: each control is large
 * enough to hit, and only what is live moves by itself (`sections-moves.test.ts` holds that nothing
 * does under reduced motion). Each section is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at. Four files of tests run it
 * (`sections.test.ts`, `sections-second.test.ts` and so on), each on a part of the sections: a file
 * is what runs beside another, and what CI gives to one runner.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import type { DrawnSection } from "./sections.js";
import { inEachScheme, type servedSections, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

/** Everything that moves by itself, as the page has it. */
const MOVING = `document.getAnimations().map((a) => [
  a.animationName,
  a.effect.getComputedTiming().duration,
  a.effect.getKeyframes()[0].easing,
  a.effect.target.matches('.kit-live[data-state=run]'),
])`;

/** Each control on the page that is under 28 pixels, also those a Tab does not stop at, but `toScale`. */
const small = (
  toScale: string,
) => `[...document.querySelectorAll('.bench-component :is(button, input:not([aria-hidden=true]), textarea, [role=option])')]
  .filter((e) => e.checkVisibility() && !e.matches(${JSON.stringify(toScale)}))
  .map((e) => ({ e, box: (e.closest('label') ?? e).getBoundingClientRect() }))
  .filter(({ box }) => box.width < 28 || box.height < 28).map(({ e }) => e.outerHTML)`;

/** Each control of `toScale`, and whether a press 13.5 pixels over and under its middle hits it. */
const reached = (toScale: string) =>
  `[...document.querySelectorAll(${JSON.stringify(toScale)})].map((e) => {
  e.scrollIntoView({ block: 'center' });
  const { x, y, width, height } = e.getBoundingClientRect();
  return [-13.5, 13.5].every((off) => document.elementFromPoint(x + width / 2, y + height / 2 + off) === e);
})`;

/** The tests of each of `sections`, on what `servedSections` gave the file. */
export function everyState(
  onSection: ReturnType<typeof servedSections>,
  sections: readonly DrawnSection[],
): void {
  describe("every state", () => {
    it.each(sections)(
      "$id: each state is drawn, axe finds nothing in light and in dark, each control is at least 28 pixels, and only the mark of what is live moves, with the steady pulse",
      async ({
        id,
        surfaces,
        states,
        once,
        toScale,
        live: expected = false,
      }) => {
        await onSection(id, async (page) => {
          const drawnOn = await page.evaluate<string[]>(
            "[...document.querySelectorAll('[data-surface]')].map((e) => e.dataset.surface)",
          );
          expect(drawnOn).toEqual(surfaces);
          for (const [place, surface] of surfaces.entries()) {
            const labels = page.locator(
              `[data-surface="${surface}"] > [role=group] > .bench-state-name`,
            );
            expect(await labels.allTextContents(), surface).toEqual(
              states.filter((name) => place === 0 || name !== once),
            );
          }
          // Counted as the page appears, while a chart is still drawn.
          const live = await page.evaluate<number>(
            "[...document.querySelectorAll('.kit-live')].filter((e) => e.checkVisibility({ visibilityProperty: true })).length",
          );
          expect(live > 0).toBe(expected);
          // What rises into place is moved by a transform, and the box of what is moved is a
          // fraction of a pixel off its size (27.99994 for 28) until it has come to rest. A control
          // that is there on a phone alone has no box here.
          await settled(page);
          expect(
            await page.evaluate<string[]>(small(toScale ?? ":not(*)")),
            id,
          ).toEqual([]);
          if (toScale !== undefined) {
            const hit = await page.evaluate<boolean[]>(reached(toScale));
            expect(hit.length, toScale).toBeGreaterThan(0);
            expect(hit, toScale).not.toContain(false);
          }
          // A chart is drawn first; once that is over only the pulses are left.
          expect(await page.evaluate<unknown[]>(MOVING)).toEqual(
            Array.from({ length: live }, () => [
              "ofs-pulse",
              1200,
              "cubic-bezier(0.45, 0, 0.55, 1)",
              true,
            ]),
          );
          await inEachScheme(page, async (colorScheme) => {
            // What appeared with the page (a toast) has come to rest: axe reads colours as drawn.
            await settled(page);
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `next-${id}-${colorScheme}.png`),
              fullPage: true,
            });
            await page.evaluate(AXE);
            const found = await page.evaluate<string[]>(
              "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
            );
            expect(found).toEqual([]);
            // No part is wider than the page, however long its text.
            expect(
              await page.evaluate<number>(
                "document.documentElement.scrollWidth - document.documentElement.clientWidth",
              ),
            ).toBe(0);
          });
        });
      },
    );
  });
}

/** The tests of each of `sections` that nothing on it moves by itself under reduced motion. */
export function nothingMoves(
  onSection: ReturnType<typeof servedSections>,
  sections: readonly DrawnSection[],
): void {
  describe("what moves by itself", () => {
    it.each(sections)("$id: nothing under reduced motion", async ({ id }) => {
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
}
