/**
 * The lists of a task's page as one line each, and a review at a glance, in a real browser over the
 * made-up server (`/workbench/shell?state=task/<id>`): closed and open, in light, in dark and on a
 * phone, where axe finds nothing and nothing is wider than it is seen; what opens a line; that one
 * closed from its end leaves the page where the person was; and the words of the risk. Every test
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
import { movesOf, settled, style } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

const axeFinds = async (page: Page) => {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
};

const wider = (page: Page) =>
  page.evaluate<string[]>(
    "[document.documentElement, ...document.querySelectorAll('main, .ofs-line-fold, .ofs-line-fold-line, .ofs-line-fold-body')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className + ' ' + e.textContent.slice(0, 60))",
  );

const shot = async (page: Page, name: string) => {
  mkdirSync(SHOTS, { recursive: true });
  await settled(page);
  await page.screenshot({ path: join(SHOTS, `next-folds-${name}.png`) });
};

const opened = async (page: Page, width: number, height = 2600) => {
  await page.setViewportSize({ width, height });
  await page.locator(".ofs-line-fold").first().waitFor();
  await settled(page);
};

/** The first review of `review-loop`: one blocker and two smaller findings. */
const review = (page: Page) => page.locator(".ofs-round-card").first();

const LOOKS = [
  ["light", "light", 1332],
  ["dark", "dark", 1332],
  ["phone", "light", 390],
  ["phone-dark", "dark", 390],
] as const;

describe("the lists of a task's page", () => {
  for (const [look, colorScheme, width] of LOOKS)
    it.each(["delivered", "review-loop", "step-in-note", "checks-failed"])(
      `%s (${look}): closed and open, axe finds nothing and nothing is wider than it is seen`,
      async (state) => {
        await on(
          `/workbench/shell?state=task/${state}`,
          async (page) => {
            await opened(page, width);
            // The newest row alone is open: of these states it is one that folds.
            expect(
              await page.locator('.ofs-line-fold[data-open="true"]').count(),
            ).toBe(["step-in-note", "review-loop"].includes(state) ? 1 : 0);
            await shot(page, `${state}-closed-${look}`);
            expect(await axeFinds(page)).toEqual([]);
            expect(await wider(page)).toEqual([]);
            await openEarlier(page);
            // On a phone what is known of a question is behind one press.
            const details = page.getByRole("button", { name: "Details" });
            if (await details.isVisible()) await details.click();
            const lines = page.locator(
              ".ofs-line-fold-line > button[aria-expanded=false]:not([aria-disabled])",
            );
            for (const line of await lines.elementHandles()) await line.click();
            await shot(page, `${state}-open-${look}`);
            expect(await axeFinds(page)).toEqual([]);
            expect(await wider(page)).toEqual([]);
          },
          { colorScheme },
        );
      },
    );
});

it("a step-in is a card as wide as the request, with its words under its title", async () => {
  await on("/workbench/shell?state=task/finished-by-hand", async (page) => {
    await opened(page, 1332, 900);
    const boxesOf = async (selector: string) =>
      Promise.all(
        (await page.locator(selector).all()).map((part) => part.boundingBox()),
      );
    const cards = await boxesOf(".ofs-step-in");
    const [bubble] = await boxesOf(".ofs-request");
    expect(cards).toHaveLength(3);
    for (const card of cards)
      expect([card?.x, card?.width]).toEqual([bubble?.x, bubble?.width]);
    const tiles = await boxesOf(".ofs-step-in-tile");
    expect(tiles.map((tile) => [tile?.width, tile?.height])).toEqual([
      [24, 24],
      [24, 24],
      [24, 24],
    ]);
  });
});

describe("a line that opens", () => {
  it("opens by a press at its far end, and by Enter and by Space", async () => {
    await on("/workbench/shell?state=task/delivered", async (page) => {
      await opened(page, 1332);
      const line = page.locator(".ofs-pull-checks .ofs-line-fold-line").first();
      const button = line.locator("button");
      const isOpen = () => button.getAttribute("aria-expanded");
      const box = await line.boundingBox();
      if (box === null) throw new Error("no line");
      await page.mouse.click(box.x + box.width - 4, box.y + box.height / 2);
      expect(await isOpen()).toBe("true");
      await button.focus();
      await page.keyboard.press("Enter");
      expect(await isOpen()).toBe("false");
      await page.keyboard.press("Space");
      expect(await isOpen()).toBe("true");
      // The ring is around the whole line, not around its name.
      expect(await style(line, "outline-style")).toBe("solid");
      await shot(page, "focus");
    });
  });

  it("closed from its end, a long one leaves what is under it where it was", async () => {
    await on("/workbench/shell?state=task/checks-many", async (page) => {
      await opened(page, 1332, 700);
      await page.getByRole("button", { name: "CI checks" }).click();
      const end = page.getByRole("button", {
        name: /^Close CI checks, from its end/,
      });
      await end.scrollIntoViewIfNeeded();
      await settled(page);
      await shot(page, "long");
      const bottom = () =>
        page.evaluate<number>(
          "document.querySelector('.ofs-pull-checks > .ofs-line-fold').getBoundingClientRect().bottom",
        );
      const was = await bottom();
      await end.click();
      await settled(page);
      expect(Math.abs((await bottom()) - was)).toBeLessThanOrEqual(1);
      expect(
        await page.evaluate("document.activeElement.textContent"),
      ).toContain("CI checks");
      await shot(page, "long-closed");
    });
  });

  it("moves nothing under reduced motion", async () => {
    await on(
      "/workbench/shell?state=task/delivered",
      async (page) => {
        await opened(page, 1332);
        expect(
          await movesOf(
            page,
            "document.querySelector('.ofs-pull-checks button').click()",
          ),
        ).toEqual([]);
      },
      { reducedMotion: "reduce" },
    );
  });
});

describe("a review at a glance", () => {
  it("opened, only its blocker is open", async () => {
    await on("/workbench/shell?state=task/review-loop", async (page) => {
      await opened(page, 1332);
      await openEarlier(page);
      expect(
        await review(page)
          .locator(".ofs-round-finding button")
          .evaluateAll((all) =>
            all.map((one) => one.getAttribute("aria-expanded")),
          ),
      ).toEqual(["true", "false", "false"]);
      await shot(page, "review");
    });
  });

  it.each(LOOKS)(
    "%s: the bars say in words what the level means and why, on focus and under the pointer",
    async (look, colorScheme, width) => {
      await on(
        "/workbench/shell?state=task/review-loop",
        async (page) => {
          await opened(page, width);
          await openEarlier(page);
          for (const [level, means] of [
            ["Low", "The checks alone decide."],
            ["Medium", "One reviewer, on its usual model."],
            ["High", "It changes package.json, which this factory lists"],
          ] as const) {
            // A review is named in what the task asks too.
            const bars = page
              .getByRole("region", { name: "Timeline" })
              .getByRole("img", {
                name: new RegExp(`^${level} risk\\. `),
              });
            if (level === "Low") await bars.focus();
            else await bars.hover();
            const words = page.getByRole("tooltip");
            await expect
              .poll(() => words.allInnerTexts(), { timeout: 5000 })
              .toEqual([expect.stringContaining(means)]);
            await shot(page, `risk-${level.toLowerCase()}-${look}`);
            expect(await axeFinds(page)).toEqual([]);
            await page.keyboard.press("Escape");
            await page.mouse.move(0, 0);
            await expect.poll(() => words.count()).toBe(0);
          }
        },
        { colorScheme },
      );
    },
  );

  it("the logo names the harness", async () => {
    await on("/workbench/shell?state=task/review-loop", async (page) => {
      await opened(page, 1332);
      await openEarlier(page);
      await review(page).getByRole("img", { name: "Codex" }).hover();
      await expect
        .poll(() => page.getByRole("tooltip").allInnerTexts())
        .toEqual(["Codex"]);
    });
  });
});
