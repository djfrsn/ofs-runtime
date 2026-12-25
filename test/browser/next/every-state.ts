/**
 * Every section of the workbench (`/workbench?section=<id>`) in one colour scheme: every state of
 * every component of the kit is there on each of its surfaces, axe finds nothing, and nothing is
 * wider than the page. Each section is also written as a picture to `test-output/ui-screenshots`,
 * for a person to look at. Two files of tests run it in light, through `every-state-light.ts`
 * (`sections.test.ts`, `sections-second.test.ts`), and two in dark (`sections-dark.test.ts`,
 * `sections-dark-second.test.ts`), each on half of the sections: a file is what CI gives to one
 * runner.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import type { DrawnSection } from "./sections.js";
import { type servedSections, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

/**
 * What else is read of a section on the same visit, once it is at rest and before anything is
 * added to the page: a visit is what the suite's time is made of, and a second test that only
 * reads the same page at rest need not load it again.
 */
export interface AlsoRead {
  /** What the test's name says of it, after "each state is drawn, and axe finds nothing". */
  readonly says: string;
  /** Before the page is at rest: what is counted while a chart is still drawn. */
  readonly first: (page: Page, section: DrawnSection) => Promise<void>;
  readonly atRest: (page: Page, section: DrawnSection) => Promise<void>;
}

/** The tests of each of `sections` in one scheme, on what `servedSections` gave the file. */
export function everyState(
  onSection: ReturnType<typeof servedSections>,
  colorScheme: "light" | "dark",
  sections: readonly DrawnSection[],
  also?: AlsoRead,
): void {
  describe("every state", () => {
    it.each(sections)(
      `$id (${colorScheme}): each state is drawn, and axe finds nothing${also?.says ?? ""}`,
      async (section) => {
        const { id, surfaces, states, once } = section;
        await onSection(
          id,
          async (page) => {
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
            // What appeared with the page (a toast) has come to rest: axe reads colours as drawn.
            await also?.first(page, section);
            await settled(page);
            await also?.atRest(page, section);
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
          },
          { colorScheme },
        );
      },
    );
  });
}
