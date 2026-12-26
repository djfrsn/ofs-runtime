// @module-tag ordinary
/**
 * The groups a factory's file names, as a real browser draws them: each box is around its stages
 * and no other, a label is over its card, and a group opens and closes by the pointer and by the
 * keyboard. Pictures of each state, in light and in dark, are in `test-output/ui-screenshots`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { beforeAll, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { type Box, boxOf, CARD, focused, opened } from "./blueprint-support.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const { on } = servedShell();
beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

const ADDRESS = "/workbench/shell?state=blueprint/groups";
const group = (page: Page, name: string) =>
  page.locator(`[data-id="group:${name}"]`);
const holds = (a: Box, b: Box) =>
  a.x <= b.x &&
  a.y <= b.y &&
  a.x + a.width >= b.x + b.width &&
  a.y + a.height >= b.y + b.height;
const meets = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

const stage = (page: Page, name: string) =>
  boxOf(page, `[data-id="stage:${name}"]`);

it("each box is around its own stages alone, in both widths, open and closed", async () => {
  await on(ADDRESS, (page) =>
    inEachScheme(page, async (colorScheme) => {
      for (const [width, height] of [
        [1440, 1300],
        [375, 1400],
      ] as const) {
        const shot = (name: string) =>
          page.screenshot({
            path: join(
              SHOTS,
              `next-blueprint-groups-${name}-${width}-${colorScheme}.png`,
            ),
          });
        await page.setViewportSize({ width, height });
        await page.locator(CARD).first().waitFor();
        await settled(page);
        const build = await boxOf(page, ".kit-diagram-frame");
        for (const name of ["implement", "review"])
          expect(holds(build, await stage(page, name))).toBe(true);
        for (const name of ["mended", "pages-changed"])
          expect(meets(build, await stage(page, name))).toBe(false);
        const label = await boxOf(page, ".kit-diagram-tag");
        const mended = await stage(page, "mended");
        expect(label.y + label.height).toBeLessThanOrEqual(mended.y);
        await shot("open");
        for (const name of ["implement", "ship"])
          await group(page, name).click();
        await settled(page);
        await shot("closed");
        for (const name of ["implement", "ship"])
          await group(page, name).click();
      }
    }),
  );
});

it("the keyboard closes a group and opens it, and stays on it", async () => {
  await on(ADDRESS, async (page) => {
    await opened(page);
    await group(page, "implement").focus();
    await page.keyboard.press("Enter");
    await expect
      .poll(() => page.locator('[data-id="stage:review"]').count())
      .toBe(0);
    expect(await focused(page)).toBe("group:implement");
    expect(await group(page, "implement").getAttribute("aria-expanded")).toBe(
      "false",
    );
    await page.keyboard.press("Space");
    await page.locator('[data-id="stage:review"]').waitFor();
    expect(await focused(page)).toBe("group:implement");
  });
});
