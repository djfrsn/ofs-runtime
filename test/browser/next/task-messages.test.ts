/**
 * The messages on a task's page and the note of an answer in a real browser, over the made-up
 * server: how much of a long one is in sight and what a press opens, that one that waits and one
 * that arrived look different, that an older one is one line, also at the width of a phone, and
 * that the keyboard reaches all of it. Every test ends by checking that the policy was not
 * violated and that every request was a GET. Each state is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { pointsOf } from "./arrow-support.js";
import { servedShell } from "./shell-support.js";
import { expectRing, inEachScheme, settled, style } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

const WIDTHS = { wide: 1332, phone: 390 } as const;

/**
 * Opens a state in each width, in light and in dark, with a picture and what axe says of each. The
 * page is opened anew for a width: one that is resized to a phone's draws the record again, and
 * what was found on it before is gone.
 */
const inEachWidth = async (
  name: string,
  body: (page: Page, width: keyof typeof WIDTHS) => Promise<void>,
) => {
  mkdirSync(SHOTS, { recursive: true });
  for (const width of ["wide", "phone"] as const)
    await on(
      `/workbench/shell?state=task/${name}`,
      async (page) => {
        await page.evaluate(AXE);
        await page.locator(".ofs-stages").first().waitFor();
        await settled(page);
        await body(page, width);
        await inEachScheme(page, async (scheme) => {
          await settled(page);
          await page.screenshot({
            path: join(SHOTS, `next-task-${name}-${width}-${scheme}.png`),
          });
          expect(
            await page.evaluate<string[]>(
              "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
            ),
          ).toEqual([]);
        });
        expect(
          await page.evaluate<number>(
            "document.documentElement.scrollWidth - document.documentElement.clientWidth",
          ),
        ).toBeLessThanOrEqual(0);
      },
      {
        before: (page) =>
          page.setViewportSize({ width: WIDTHS[width], height: 1900 }),
      },
    );
};

const heightOf = async (page: Page, selector: string) =>
  (await page.locator(selector).first().boundingBox())?.height ?? 0;

const WORDS = ".ofs-message[data-stand='arrived'] .ofs-message-words";

describe("the messages of a task", () => {
  it("a long one shows about six lines, a press opens the rest, and its markup ran nothing", async () => {
    await inEachWidth("message-long", async (page) => {
      const words = page.locator(WORDS);
      const line = Number.parseFloat(await style(words, "line-height"));
      const folded = await heightOf(page, WORDS);
      expect(folded / line).toBeGreaterThan(5);
      expect(folded / line).toBeLessThan(7);
      const all = page.getByRole("button", { name: "Show all" });
      await all.focus();
      await page.keyboard.press("Enter");
      const less = page.getByRole("button", { name: "Show less" });
      await less.waitFor();
      expect(await heightOf(page, WORDS)).toBeGreaterThan(20 * line);
      expect(
        await words.evaluate((e): number => e.scrollHeight - e.clientHeight),
      ).toBeLessThanOrEqual(1);
      expect(await page.locator(".ofs-message script").count()).toBe(0);
      expect(await page.title()).not.toBe("ran");
      await expectRing(less, page);
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({
        path: join(
          SHOTS,
          `next-task-message-long-open-${page.viewportSize()?.width}.png`,
        ),
      });
      await page.keyboard.press("Enter");
      await all.waitFor();
      expect(await heightOf(page, WORDS)).toBe(folded);
    });
  });

  it("one that waits has dashes and one that arrived is filled; an older one is one line, whatever it is", async () => {
    await inEachWidth("message-older", async (page) => {
      const older = page.locator(".ofs-message[data-older]");
      expect(await older.count()).toBe(2);
      for (const box of await older.locator(".ofs-message-box").all()) {
        expect((await box.boundingBox())?.height).toBeLessThan(44);
        await box.getByText(/waiting|delivered/).waitFor();
      }
      const border = (stand: string) =>
        style(
          page
            .locator(`.ofs-message[data-stand='${stand}'] > .ofs-message-box`)
            .first(),
          "border-top-style",
        );
      expect(await border("waits")).toBe("dashed");
      expect(await border("arrived")).toBe("solid");
      const row = older.first().locator(".ofs-message-row");
      const arrow = row.locator(".kit-icon").first();
      expect(await pointsOf(arrow)).toBe("right");
      await row.click();
      await settled(page);
      expect(await pointsOf(arrow)).toBe("down");
      await older.first().getByRole("button", { name: "Show all" }).waitFor();
      await page.screenshot({
        path: join(
          SHOTS,
          `next-task-message-older-open-${page.viewportSize()?.width}.png`,
        ),
      });
      await row.click();
      await settled(page);
    });
  });
});

describe("the note of an answer", () => {
  it("is open in the newest row, and closes on a press, with its first words in its card", async () => {
    await inEachWidth("answer-noted", async (page) => {
      const row = page.getByRole("button", { name: /^ship approve/ });
      expect(await row.getAttribute("aria-expanded")).toBe("true");
      expect(await pointsOf(row.locator(".kit-icon").first())).toBe("down");
      const open = await heightOf(page, ".ofs-stage-gate:has(button)");
      await row.click();
      await settled(page);
      // The press hid the card of the row: it comes with the pointer again.
      await page.mouse.move(0, 0);
      await row.hover();
      const card = page.getByRole("tooltip");
      await card.getByText(/^Keep it to the index\. The search/).waitFor();
      await page.mouse.move(0, 0);
      await card.waitFor({ state: "detached" });
      expect(await pointsOf(row.locator(".kit-icon").first())).toBe("right");
      expect(await heightOf(page, ".ofs-stage-gate:has(button)")).toBeLessThan(
        open / 2,
      );
      await page.screenshot({
        path: join(
          SHOTS,
          `next-task-answer-noted-closed-${page.viewportSize()?.width}.png`,
        ),
      });
      await row.click();
    });
  });
});
