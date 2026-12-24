/**
 * The tasks of every factory in a real browser: each state over the made-up server
 * (`/workbench/shell?state=all-tasks/<id>`), in light and in dark, where axe finds nothing; and over
 * the fixture home, the way there from the Dashboard and from an old address. Every test ends by
 * checking that the policy was not violated and that every request was a GET (`shell-support.ts`).
 * Each state is also written as a picture to `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { pathOf, servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["many-factories", /design-kit/],
  ["one-factory", /checkout-limits/],
  ["nothing-waiting", /release-train/],
  ["one-unreadable", /1 factory can't be shown/],
  ["one-chosen", /gift-message/],
  ["no-task", /No tasks on this machine yet/],
  ["long-names", /storefront \(storefront-/],
  ["loading", /Loading the tasks/],
  ["unavailable", /The control room's server does not answer/],
];

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

describe("every state of the tasks of every factory", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(STATES)(
      `%s (${colorScheme}): it says so, axe finds nothing, and nothing is wider than it is seen`,
      async (state, words) => {
        await on(
          `/workbench/shell?state=all-tasks/${state}`,
          async (page) => {
            await page.setViewportSize({ width: 1280, height: 1100 });
            await expect
              .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
              .toMatch(words);
            // A state that is loading keeps its read open, by design.
            await settled(page, { reading: state.endsWith("loading") });
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `next-all-tasks-${state}-${colorScheme}.png`),
            });
            expect(await axeFinds(page)).toEqual([]);
            for (const width of [1280, 390]) {
              await page.setViewportSize({ width, height: 1100 });
              // The sidebar takes a moment to become a rail in the narrow window.
              await expect
                .poll(() =>
                  page.evaluate<number>(
                    "Math.max(...[document.documentElement, ...document.querySelectorAll('main, .ofs-long')].map((e) => e.scrollWidth - e.clientWidth))",
                  ),
                )
                .toBeLessThanOrEqual(0);
            }
          },
          { colorScheme },
        );
      },
    );
});

const factoriesOf = (page: Page) =>
  page.evaluate<string[]>(
    "[...new Set([...document.querySelectorAll('.ofs-long-link')].map((e) => new URL(e.href).pathname.split('/')[1]))].sort()",
  );

describe("over the fixture home", () => {
  it("the Dashboard leads to the tasks of every factory, which one filter narrows to one", async () => {
    await on(`/${factory("storefront")}/dashboard`, async (page) => {
      await page.getByRole("link", { name: "All tasks" }).click();
      await page.locator(".ofs-long-link").first().waitFor();
      expect(pathOf(page)).toBe(`/${factory("storefront")}/all-tasks`);
      expect(await page.title()).toMatch(/^\(\d+\) Tasks · ofs control room$/);
      const every = await factoriesOf(page);
      expect(every).toContain(factory("storefront"));
      expect(every).toContain(factory("docs-site"));
      await page.getByRole("button", { name: /^Factory/ }).click();
      await page.getByRole("menuitemradio", { name: "docs-site" }).click();
      await expect
        .poll(() => factoriesOf(page))
        .toEqual([factory("docs-site")]);
      expect(page.url()).toContain(`?factory=${factory("docs-site")}`);
    });
  });

  it("an old address of the tasks that names no factory leads there, with its filters", async () => {
    await on("/#/tasks?status=failed", async (page) => {
      await page.locator(".ofs-long-link").first().waitFor();
      expect(new URL(page.url()).pathname).toMatch(/\/all-tasks$/);
      expect(new URL(page.url()).search).toBe("?status=failed");
      expect(
        await page
          .getByRole("tab", { name: /^Failed/ })
          .getAttribute("aria-selected"),
      ).toBe("true");
    });
  });
});
