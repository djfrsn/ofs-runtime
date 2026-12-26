// @module-tag ordinary
/**
 * The opened stages of a task in a real browser, over the made-up server: a stage of each kind,
 * with names that say nothing (`/workbench/shell?state=task/opened-kinds`), in light, in dark and
 * on a phone, where axe finds nothing and nothing is wider than it is seen; what the pointer and
 * the keyboard reach in a block; and the way to a stage's page and to its conversation. Every test
 * ends by checking that the policy was not violated and that every request was a GET
 * (`shell-support.ts`).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { openEarlier, servedShell } from "./shell-support.js";
import { settled, style } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();
const PAGE = "/workbench/shell?state=task/opened-kinds";

const axeFinds = async (page: Page) => {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
};

const wider = (page: Page) =>
  page.evaluate<string[]>(
    "[document.documentElement, ...document.querySelectorAll('main, .ofs-stages, .ofs-stage-row, .ofs-block, .ofs-block dd, .ofs-block-by, .ofs-block-findings, .ofs-block-finding, .ofs-reply')].filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0).map((e) => e.className + ' ' + e.textContent.slice(0, 60))",
  );

/** The block of the visit with that number, each opened from the path or the line of those before. */
const block = (page: Page, n: number) =>
  page.locator(`.ofs-block:has(> a[href$="?stage=${n}"])`).first();

/** Each stage opened, by keyboard where that is asked. */
const opened = async (page: Page, width = 1332) => {
  await page.setViewportSize({ width, height: 2400 });
  await openEarlier(page);
  if (width < 600)
    for (;;) {
      const shut = page.locator(".ofs-stage-fold[aria-expanded=false]");
      if ((await shut.count()) === 0) break;
      await shut.first().press("Enter");
      await settled(page);
    }
  await expect.poll(() => page.locator(".ofs-block").count()).toBe(7);
  await page.evaluate("document.fonts.ready.then(() => true)");
  await settled(page);
};

const shot = async (page: Page, name: string) => {
  mkdirSync(SHOTS, { recursive: true });
  await settled(page);
  await page.screenshot({ path: join(SHOTS, `next-opened-${name}.png`) });
};

describe("a stage of each kind, opened", () => {
  it.each([
    ["light", "light", 1332],
    ["dark", "dark", 1332],
    ["phone", "light", 390],
    ["phone-dark", "dark", 390],
  ] as const)(
    "%s: each says what is recorded of it, axe finds nothing, and nothing is wider than it is seen",
    async (look, colorScheme, width) => {
      await on(
        PAGE,
        async (page) => {
          await opened(page, width);
          const said = await Promise.all(
            [1, 2, 5, 6, 7].map((n) => block(page, n).innerText()),
          );
          expect(said).toEqual([
            expect.stringMatching(/^Built the index[\s\S]*Files[\s\S]*Opus/),
            expect.stringMatching(
              /^Changes requested[\s\S]*Criteria[\s\S]*Findings[\s\S]*3 more[\s\S]*gpt-terra/,
            ),
            expect.stringMatching(/newest main[\s\S]*Passed[\s\S]*Runs/),
            expect.stringMatching(
              /^Does this[\s\S]*Answer[\s\S]*Note[\s\S]*sam/,
            ),
            expect.stringMatching(/^#132[\s\S]*State[\s\S]*CI/),
          ]);
          await shot(page, look);
          expect(await axeFinds(page)).toEqual([]);
          expect(await wider(page)).toEqual([]);
          await block(page, 2)
            .getByRole("button", { name: "3 more findings" })
            .click();
          expect(
            await block(page, 2).locator(".ofs-block-finding").count(),
          ).toBe(5);
          await shot(page, `${look}-findings`);
          expect(await wider(page)).toEqual([]);
        },
        { colorScheme },
      );
    },
  );
});

describe("the block of an opened stage", () => {
  it("is one link: under the pointer all of it is lit, and a press at any place opens the stage's page", async () => {
    await on(PAGE, async (page) => {
      for (const at of ["title", "end", "worker"] as const) {
        await page.goto(new URL(PAGE, page.url()).href);
        await opened(page);
        const one = block(page, 1);
        const rest = await style(one, "background-color");
        const box = await one.boundingBox();
        if (box === null) throw new Error("no block");
        if (at === "worker")
          await one.getByRole("img", { name: "Lifecycle worker" }).hover();
        else
          await page.mouse.move(
            at === "title" ? box.x + 12 : box.x + box.width - 6,
            at === "title" ? box.y + 14 : box.y + box.height - 6,
          );
        await settled(page);
        expect(await style(one, "background-color")).not.toBe(rest);
        await page.mouse.down();
        await page.mouse.up();
        await page.locator(".ofs-visit-main").waitFor();
      }
    });
  });

  it("by keyboard alone: the block, then its worker, which says its name, and Enter opens the page", async () => {
    await on(PAGE, async (page) => {
      await opened(page);
      const one = block(page, 1);
      const link = one.getByRole("link", { name: "Open Mull" });
      await link.focus();
      expect(await style(link, "outline-style")).toBe("solid");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      const worker = one.getByRole("img", { name: "Lifecycle worker" });
      expect(
        await worker.evaluate(
          (part) => part === part.ownerDocument.activeElement,
        ),
      ).toBe(true);
      await expect
        .poll(() => page.getByRole("tooltip").allInnerTexts())
        .toEqual(["Lifecycle worker"]);
      await shot(page, "worker-focus");
      expect(await axeFinds(page)).toEqual([]);
      await link.focus();
      await page.keyboard.press("Enter");
      await page.locator(".ofs-visit-main").waitFor();
    });
  });

  it("the icon at the end of a stage's row leads to its page with the conversation asked for", async () => {
    await on(PAGE, async (page) => {
      await opened(page);
      const talk = page.getByRole("link", {
        name: "Open the conversation of Mull",
      });
      const box = await talk.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(28);
      expect(box?.height).toBeGreaterThanOrEqual(28);
      expect(await talk.getAttribute("href")).toMatch(
        /\?stage=1&conversation=open$/,
      );
      await talk.press("Enter");
      await page.locator(".ofs-visit-main").waitFor();
    });
  });
});
