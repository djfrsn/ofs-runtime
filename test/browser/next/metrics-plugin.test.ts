/**
 * The tab of a plugin's measures on the Metrics page, in a real browser: each state of it over the
 * made-up server, in windows 1440 and 390 wide, in light and in dark, where axe finds nothing and
 * nothing is cut off; and the way from a number to its tasks and back, by keyboard. Each state is
 * also written as a picture to `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["plugin", /It last answered 4m ago\./],
  ["plugin-by-worker", /Not split by worker: Cost of previews\./],
  ["plugin-all-time", /For each week/],
  ["plugin-behind", /The median of the values is \dh/],
  ["plugin-paused", /Last good data:/],
  ["plugin-one", /1 task\s/],
  ["plugin-nothing", /0 tasks/],
  ["plugin-long-names", /0Check that the pull request/],
  ["plugin-unread", /The numbers of example\.quality cannot be read\./],
  ["plugin-gone", /268 of 420 tasks that ended/],
  ["plugin-loading", /Loading/],
];

const stateAt = (state: string) => `/workbench/shell?state=metrics/${state}`;

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

/** What is wider than its place: the page, a card, or a number with the line under it. */
const cutOff = (page: Page) =>
  page.evaluate<string[]>(
    `[document.documentElement, ...document.querySelectorAll('main, main .ofs-metric-card, main .ofs-kpi, main .ofs-kpi-value, main .ofs-kpi-note, main .ofs-kpi-shift')]
      .filter((e) => e.scrollWidth > e.clientWidth)
      .map((e) => e.tagName + '.' + e.className + ': ' + e.textContent.slice(0, 80))`,
  );

/** The titles a control of their card leaves too little room for, or stands on. */
const squeezed = (page: Page) =>
  page.evaluate<string[]>(
    `[...document.querySelectorAll('main .ofs-metric-head')].flatMap((head) => {
      const [words, control] = [...head.children].map((e) => e.getBoundingClientRect());
      const over = control && words.right > control.left && words.bottom > control.top;
      return words.width < 140 || over ? [head.textContent] : [];
    })`,
  );

const WINDOWS = [
  { width: 1440, height: 2400 },
  { width: 390, height: 4200 },
];

describe("every state of a plugin's tab", () => {
  it.each(STATES)(
    "%s, wide and narrow, in light and in dark: it says so, axe finds nothing, and nothing is cut off",
    async (state, words) => {
      await on(stateAt(state), (page) =>
        inEachScheme(page, async (colorScheme) => {
          for (const size of WINDOWS) {
            await page.setViewportSize(size);
            await expect
              .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
              .toMatch(words);
            await settled(page, { reading: state.endsWith("loading") });
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(
                SHOTS,
                `next-metrics-${state}-${size.width}-${colorScheme}.png`,
              ),
            });
            expect(await axeFinds(page)).toEqual([]);
            expect(await cutOff(page)).toEqual([]);
            expect(await squeezed(page)).toEqual([]);
          }
        }),
      );
    },
  );
});

it("a number leads to its tasks by keyboard, and Close leads back", async () => {
  await on(stateAt("plugin"), async (page) => {
    const shipped = page.getByRole("group", { name: "Shipped" });
    await shipped.getByRole("link").focus();
    const value = await shipped.getByRole("link").innerText();
    await page.keyboard.press("Enter");
    const card = page.getByRole("region", { name: "Tasks behind Shipped" });
    await card.getByText(`The values add up to ${value}.`).waitFor();
    await card.getByRole("link", { name: "Close" }).focus();
    await page.keyboard.press("Enter");
    await card.waitFor({ state: "detached" });
    expect(await shipped.getByRole("link").innerText()).toBe(value);
  });
});
