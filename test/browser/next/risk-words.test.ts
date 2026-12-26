// @module-tag ordinary
// @walks words
/**
 * The risk on a review's row of a task's page, in a real browser over the made-up server: what each
 * level says of itself on focus and under the pointer, in light, in dark and on a phone, where axe
 * finds nothing. The sentences are the ones every page says of a risk (`pages/task/risk-words.ts`).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { openEarlier, servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);
const FINDS =
  "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))";

const { on } = servedShell();
mkdirSync(SHOTS, { recursive: true });

describe("the risk of a review", () => {
  it.each([1332, 390])(
    "%i wide, the bars say in words what the level means and why, on focus and under the pointer",
    async (width) => {
      await on("/workbench/shell?state=task/review-loop", async (page) => {
        await page.setViewportSize({ width, height: 2600 });
        await page.locator(".ofs-stages").first().waitFor();
        await settled(page);
        await openEarlier(page);
        await inEachScheme(page, async (look) => {
          for (const [level, means] of [
            ["Low", "No reviewer: the checks alone decide."],
            ["Medium", "One reviewer, on its usual model."],
            ["High", "It changes package.json, which this factory lists"],
          ] as const) {
            // A review is named in what the task asks too.
            const bars = page
              .getByRole("region", { name: "Timeline" })
              .getByRole("img", { name: new RegExp(`^${level} risk\\. `) });
            if (level === "Low") await bars.focus();
            else await bars.hover();
            const words = page.getByRole("tooltip");
            await expect
              .poll(() => words.allInnerTexts(), { timeout: 5000 })
              .toEqual([expect.stringContaining(means)]);
            await settled(page);
            await page.screenshot({
              path: join(
                SHOTS,
                `next-folds-risk-${level.toLowerCase()}-${width}-${look}.png`,
              ),
            });
            await page.evaluate(AXE);
            expect(await page.evaluate<string[]>(FINDS)).toEqual([]);
            await page.keyboard.press("Escape");
            if (level === "Low") await bars.blur();
            await page.mouse.move(0, 0);
            await expect.poll(() => words.count()).toBe(0);
          }
        });
      });
    },
  );
});
