// @module-tag ordinary
/**
 * The plans of a factory in a real browser: the list and the Dashboard's row, wide and on a phone,
 * in light and in dark, where nothing is cut off and axe finds nothing; and the name of a version
 * under the pointer and with the keyboard. What they say: `app/src/plans/plans.test.tsx`. Pictures
 * go to `test-output/ui-screenshots`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);
const FINDS =
  "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))";

const { on, factory } = servedShell();

const WIDE = { width: 1440, height: 1100 };
const PHONE = { width: 390, height: 844 };

/** What is on its way for good in a state that is loading is not waited for. */
const rest = (page: Page, state: string) =>
  settled(page, { reading: state.endsWith("-loading") });

const at = (
  state: string,
  size: typeof WIDE,
  body: (page: Page) => Promise<void>,
  colorScheme: "light" | "dark" = "light",
) =>
  on(
    `/workbench/shell?state=${state}`,
    async (page) => {
      await page.setViewportSize(size);
      await page.locator("main h1").waitFor();
      await rest(page, state);
      await body(page);
    },
    { colorScheme },
  );

/** What is wider than its place. A name that ends in an ellipsis has its whole text in its title. */
const CUT = `[document.documentElement, ...document.querySelectorAll("main, .ofs-plans, .ofs-plans *, .ofs-plans-way, .ofs-plans-way *")]
  .filter((e) => e.scrollWidth - e.clientWidth > 1 && e.clientWidth > 1 && !e.matches(".kit-spoken, svg *, [title]"))
  .map((e) => e.getAttribute("class") || e.tagName)`;

const STATES = [
  "tasks/plans",
  "tasks/plans-none",
  "tasks/plans-unread",
  "tasks/plans-long-names",
  "tasks/plans-loading",
  "dashboard/plan",
  "dashboard/plan-long-names",
  "dashboard/plan-unread",
  "dashboard/plan-loading",
];

/** Opens every row that opens. */
async function openAll(page: Page, state: string): Promise<void> {
  const closed = page.locator("main .ofs-plans button[aria-expanded=false]");
  while ((await closed.count()) > 0) await closed.first().click();
  await page.mouse.move(0, 0);
  await rest(page, state);
}

describe("AC7: each state of the plans", () => {
  for (const colorScheme of ["light", "dark"] as const)
    for (const size of [WIDE, PHONE])
      it.each(STATES)(
        `%s, ${size.width} wide (${colorScheme}): nothing is cut off or scrolls sideways, and axe finds nothing`,
        async (state) => {
          await at(
            state,
            size,
            async (page) => {
              mkdirSync(SHOTS, { recursive: true });
              const name = `${state.replace("/", "-")}-${size.width}-${colorScheme}`;
              await page.screenshot({ path: join(SHOTS, `next-${name}.png`) });
              await openAll(page, state);
              expect(await page.evaluate<string[]>(CUT)).toEqual([]);
              await page.evaluate(AXE);
              expect(await page.evaluate<string[]>(FINDS)).toEqual([]);
            },
            colorScheme,
          );
        },
      );
});

it("AC3: a tag says its name under the pointer, and while its row has the keyboard's focus", async () => {
  await at("tasks/plans", WIDE, async (page) => {
    const tip = page.locator(".ofs-plans-tip", { hasText: "Major version" });
    expect(await tip.isVisible()).toBe(false);
    await page.getByRole("img", { name: "Major version" }).hover();
    await expect.poll(() => tip.isVisible()).toBe(true);
    await page.mouse.move(0, 0);
    await expect.poll(() => tip.isVisible()).toBe(false);
    await page
      .getByRole("button", { name: /The same notes on every device/ })
      .focus();
    await page.keyboard.press("Tab");
    await expect.poll(() => tip.isVisible()).toBe(true);
  });
});

it("AC4: a factory of the served home that keeps no plans has no tab and no row", async () => {
  await on(`/${factory("storefront")}/tasks`, async (page) => {
    await page.locator(".ofs-long-link").first().waitFor();
    await settled(page);
    expect(await page.locator(".ofs-plans-tabs").count()).toBe(0);
  });
  await on(`/${factory("storefront")}/dashboard`, async (page) => {
    await settled(page);
    expect(await page.locator(".ofs-plans-way").count()).toBe(0);
  });
});
