/**
 * "Stages" on the page of a task, in a real browser over the made-up server: a
 * press on a step opens its stage in the timeline, in view, and a second one takes it away, by the
 * pointer and by the keyboard; the folded path, and how it lines up in a wide window and in a
 * phone's; and the contrast of an opened step in both schemes. Pictures of each go to
 * `test-output/ui-screenshots`. Every test ends by checking that no policy was violated.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { expectRing, inEachScheme, settled } from "./support.js";

const { on } = servedShell();

const at = (
  state: string,
  size: { width: number; height: number },
  body: (page: Page) => Promise<void>,
) =>
  on(`/workbench/shell?state=task/${state}`, async (page) => {
    await page.setViewportSize(size);
    await page.locator("main h1").waitFor();
    await settled(page);
    await body(page);
  });

const WIDE = { width: 1332, height: 900 };
const PHONE = { width: 390, height: 844 };

const step = (page: Page, name: RegExp) =>
  page.getByRole("region", { name: "Stages" }).getByRole("button", { name });
/** The rows in the timeline that stand open, of the stage a step is of. */
const opened = (page: Page, stage: string) =>
  page
    .locator('.ofs-stages .ofs-stage-row:has([aria-expanded="true"])')
    .filter({ hasText: stage });

async function shoot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  await inEachScheme(page, async (scheme) => {
    await settled(page);
    await page.screenshot({
      path: join(SHOTS, `next-path-${name}-${scheme}.png`),
    });
  });
}

describe("a press on a step of the path", () => {
  it.each([
    ["wide", WIDE],
    ["phone", PHONE],
  ] as const)(
    "%s: opens both visits of its stage, in view, and a second takes them away",
    async (name, size) => {
      await at("path-sent-back", size, async (page) => {
        const review = step(page, /^Review/);
        await review.click();
        await settled(page);
        await expect.poll(() => opened(page, "Review").count()).toBe(2);
        const box = await opened(page, "Review").first().boundingBox();
        expect(box?.y).toBeGreaterThanOrEqual(0);
        expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThan(size.height);
        await shoot(page, `opened-${name}`);
        await review.click();
        await expect.poll(() => opened(page, "Review").count()).toBe(0);
        expect(
          await page
            .locator(".ofs-stages .ofs-stage-name", { hasText: "Review" })
            .count(),
        ).toBe(0);
        // The step is still where the pointer is.
        await expect.poll(() => review.isVisible()).toBe(true);
        await shoot(page, `taken-away-${name}`);
      });
    },
  );

  it("by the keyboard the same: Enter opens, Enter again takes away, and the step keeps the focus and its ring", async () => {
    await at("path-sent-back", WIDE, async (page) => {
      const plan = step(page, /^Plan/);
      await page.getByRole("link", { name: "Stages" }).focus();
      await page.keyboard.press("Tab");
      await expectRing(plan, page);
      await page.keyboard.press("Enter");
      await expect.poll(() => opened(page, "Plan").count()).toBe(1);
      expect(await plan.getAttribute("aria-expanded")).toBe("true");
      await shoot(page, "focus");
      await page.keyboard.press("Enter");
      await expect.poll(() => opened(page, "Plan").count()).toBe(0);
      await expectRing(plan, page);
    });
  });
});

it.each([
  ["wide", WIDE],
  ["phone", PHONE],
] as const)(
  "more than four stages, %s: one row opens those ahead",
  async (name, size) => {
    await at("path-scoping", size, async (page) => {
      const rest = step(page, /^4 more stages/);
      await rest.scrollIntoViewIfNeeded();
      const folded = await page.locator(".ofs-path-step").count();
      await shoot(page, `folded-${name}`);
      await rest.click();
      await settled(page);
      expect(await page.locator(".ofs-path-step").count()).toBeGreaterThan(
        folded,
      );
      // Those it opened stand in line with the first and the current one.
      const lefts = await page.evaluate<number[]>(
        "[...document.querySelectorAll('.ofs-path-dot')].map((dot) => dot.getBoundingClientRect().x)",
      );
      expect(new Set(lefts).size).toBe(1);
      // And their fill reaches as far, on both sides.
      const fills = await page.evaluate<string[]>(
        "[...document.querySelectorAll('.ofs-path-step')].map((one) => { const { left, right } = one.getBoundingClientRect(); return left + ' to ' + right; })",
      );
      expect(new Set(fills).size).toBe(1);
      await page.locator(".ofs-path-step").last().scrollIntoViewIfNeeded();
      await shoot(page, `unfolded-${name}`);
    });
  },
);
