/**
 * Every section of the workbench (`/workbench?section=<id>`) in one colour scheme: every state of
 * every component of the kit is there on each of its surfaces, axe finds nothing, and nothing is
 * wider than the page. Each section is also written as a picture to `test-output/ui-screenshots`,
 * for a person to look at. One file of tests runs it in light and one in dark
 * (`sections.test.ts`, `sections-dark.test.ts`): a file is what CI gives to one runner.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { SECTIONS } from "./sections.js";
import { type servedSections, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

/** The tests of every section in one scheme, on what `servedSections` gave the file. */
export function everyState(
  onSection: ReturnType<typeof servedSections>,
  colorScheme: "light" | "dark",
): void {
  describe("every state", () => {
    it.each(SECTIONS)(
      `$id (${colorScheme}): each state is drawn, and axe finds nothing`,
      async ({ id, surfaces, states, once }) => {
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
          },
          { colorScheme },
        );
      },
    );
  });
}
