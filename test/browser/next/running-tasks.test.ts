// @module-tag ordinary
/**
 * The counts of the sidebar and the list behind the number of running tasks, in a real browser:
 * what is pressed where, where the list stands, and what scrolls in it. What it says and how it
 * follows the tasks is `app/src/shell/running-tasks.test.tsx`. The open list is also written as a
 * picture to `test-output/ui-screenshots`, in light and in dark.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { boxOf, servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

/** The page inside the made-up frame asks again for what it has no answer for (`shell-motion.test.ts`). */
const FRAME_ALONE = { reading: true } as const;

const LIST = ".ofs-list-popover";
const pagesOf = (page: Page) =>
  page.getByRole("navigation", { name: "storefront" });
const countOf = (page: Page) =>
  pagesOf(page).getByRole("button", { name: /running$/ });

async function opened(page: Page): Promise<void> {
  await countOf(page).click();
  await page.locator(`${LIST} li`).first().waitFor();
  await settled(page, FRAME_ALONE);
}

describe("the count of running tasks", () => {
  it("is pressed by itself, and everything else on the row is the link", async () => {
    await on("/workbench/shell?state=work", async (page) => {
      await countOf(page).waitFor();
      await settled(page, FRAME_ALONE);
      const count = await countOf(page).boundingBox();
      const waiting = await pagesOf(page)
        .locator(".shell-work[data-kind=waiting]")
        .boundingBox();
      if (count === null || waiting === null) throw new Error("not drawn");
      const at = (x: number, y: number) =>
        page.evaluate<string>(
          `(() => { const e = document.elementFromPoint(${x}, ${y}); return e.closest('button, a')?.tagName ?? e.className; })()`,
        );
      const middle = count.y + count.height / 2;
      expect(await at(count.x + count.width / 2, middle)).toBe("BUTTON");
      // Just before it, between the two, on the count that waits, and past it.
      for (const x of [
        count.x - 3,
        (count.x + count.width + waiting.x) / 2,
        waiting.x + waiting.width / 2,
        waiting.x + waiting.width + 3,
      ])
        expect(await at(x, middle)).toBe("A");
      // What a hand must hit is no smaller than the least a target may be.
      const reach = [middle - 11.5, middle + 11.5];
      for (const y of reach)
        expect(await at(count.x + count.width / 2, y)).toBe("BUTTON");
    });
  });

  it("opens a list that axe finds nothing in, and whose place no count moves", async () => {
    await on("/workbench/shell?state=work", async (page) => {
      await inEachScheme(page, async (scheme) => {
        if ((await page.locator(LIST).count()) === 0) await opened(page);
        await settled(page, FRAME_ALONE);
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({
          path: join(SHOTS, `next-running-tasks-${scheme}.png`),
        });
        await page.evaluate(AXE);
        expect(
          await page.evaluate<string[]>(
            `axe.run('${LIST}').then((r) => r.violations.map((v) => v.id))`,
          ),
        ).toEqual([]);
      });
      const before = await boxOf(page, LIST);
      // Wider counts, as more tasks run and wait: the list hangs from the row and not from them.
      await page.evaluate(
        "for (const one of document.querySelectorAll('.shell-pages .shell-work')) one.append('99+')",
      );
      await settled(page, FRAME_ALONE);
      expect(await boxOf(page, LIST)).toEqual(before);
    });
  });

  it("scrolls a long list inside it, cuts a long title, and keeps “All running” in sight", async () => {
    await on("/workbench/shell?state=work-much", async (page) => {
      await opened(page);
      const list = await boxOf(page, LIST);
      expect(list.y + list.height).toBeLessThanOrEqual(860);
      const wide = await page.evaluate<[number, number, number, number]>(
        `(() => { const l = document.querySelector('${LIST} ul'); return [l.scrollWidth, l.clientWidth, l.scrollHeight, l.clientHeight]; })()`,
      );
      expect(wide[0]).toBe(wide[1]);
      expect(wide[2]).toBeGreaterThan(wide[3]);
      const all = page.getByRole("link", { name: "All running" });
      const last = page.locator(`${LIST} li a`).last();
      await page.keyboard.press("End");
      await page.keyboard.press("ArrowUp");
      expect(await last.evaluate((link) => link.matches(":focus"))).toBe(true);
      const foot = await all.boundingBox();
      const row = await last.boundingBox();
      if (foot === null || row === null) throw new Error("not drawn");
      expect(row.y + row.height).toBeLessThanOrEqual(foot.y);
      expect(foot.y + foot.height).toBeLessThanOrEqual(list.y + list.height);
    });
  });

  it("is reached and left by the keyboard alone", async () => {
    await on("/workbench/shell?state=work", async (page) => {
      await countOf(page).waitFor();
      await pagesOf(page)
        .getByRole("link", { name: /^Tasks/ })
        .focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await page.locator(`${LIST} li`).first().waitFor();
      const focused = () =>
        page.evaluate<string | null>(
          "document.activeElement?.getAttribute('href') ?? document.activeElement?.className ?? null",
        );
      await expect.poll(focused).toMatch(/t-run1$/);
      await page.keyboard.press("ArrowDown");
      expect(await focused()).toMatch(/t-run2$/);
      await page.keyboard.press("Escape");
      await page.locator(LIST).waitFor({ state: "detached" });
      await expect.poll(focused).toBe("shell-work");
    });
  });
});
