// @walks states words
/**
 * The control room's frame in every state it can be in, each over its made-up server
 * (`/workbench/shell?state=<id>`), in light and in dark: the state says itself in words, axe finds
 * nothing and the server's policy is not violated. Each is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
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

/**
 * Written out here and not read from the app, so a state that is lost there is missed here: where
 * each says what it is, and the words.
 */
const STATES: [state: string, part: string, words: RegExp][] = [
  ["runner-alive", ".shell-top", /Runner online/],
  ["runner-not-alive", ".shell-top", /Runner offline/],
  ["runner-works", ".shell-top", /Runner online/],
  ["runner-rests", ".shell-top", /Runner online/],
  ["runner-hands-over", ".shell-top", /Handing over, 2 steps left/],
  [
    "live",
    ".shell-top",
    /^storefront Tasks Cost per merged PR .* Runner online/,
  ],
  ["paused", ".shell-live", /^Paused since 10:42 · retrying$/],
  ["never-connected", ".shell-live", /^Never connected · retrying$/],
  ["dashboard", ".shell-where", /^Dashboard$/],
  ["no-factory", ".shell-sidebar", /No factory is registered\./],
  ["one-factory", ".shell-pages", /Tasks , 2 waiting on you/],
  ["six-factories", ".shell-groups", /data-pipeline/],
  ["many-factories", ".shell-groups", /factory-24/],
  [
    "problem-states",
    ".shell-groups",
    /Can't run here.*2 errors.*1 error.*Can't be shown/,
  ],
  ["long-name", ".shell-where", /with-a-name-that-does-not-fit/],
  ["nothing-recent", ".shell-sidebar", /No task has been started yet\./],
  ["counts-0", ".shell-pages", /Tasks Blueprint.*Self-improvement 0 proposals/],
  ["counts-1", ".shell-pages", /Tasks , 1 waiting on you/],
  ["counts-over-99", ".shell-pages", /Tasks , 99\+ waiting on you/],
  ["gate-opens", ".kit-toasts", /A gate is open: checkout-limits/],
  ["gates-open", ".kit-toasts", /3 gates opened/],
  ["rail", ".shell-sidebar[data-rail=true]", /Expand the sidebar/],
  ["actor", ".shell-actor", /^R release-desk$/],
  ["no-actor", ".shell-top", /Runner online$/],
  ["not-found", "main", /There is no page at this address/],
  ["plugin-page", ".shell-pages", /Quality/],
  ["plugin-view", ".shell-pages", /Metrics QA cycles from the plugin/],
  [
    "experimental",
    ".shell-pages",
    /Automations Scorers Self-improvement 1 proposal to answer Benchmarks Metrics/,
  ],
  ["switched-off", "main", /^Scorers Experimental, switched off/],
  [
    "work",
    ".shell-groups",
    /Tasks , 3 running, 1 waiting on you.*docs-site Can run here 12 running ?, 4 waiting on you.*release-train Can run here 3 running billing Can run here support-desk Can't run here 1 running/,
  ],
  ["work-runs", ".shell-pages", /Tasks , 3 running 3 running Blueprint/],
  ["work-waits", ".shell-pages", /Tasks , 1 waiting on you/],
  ["work-much", ".shell-pages", /Tasks , 99\+ running, 99\+ waiting on you/],
  ["nothing-finished", ".shell-top", /none merged 30d.* 0 30d.*none completed/],
  ["numbers-long", ".shell-top", /≥ \$12,345 30d.* 1,204 30d.* 12d 14h 30d/],
  ["numbers-awaited", ".shell-top", /Median time to completion loading Runner/],
  ["numbers-not-available", ".shell-top", /(not available 30d.*){3}/],
  ["loading", "main", /Loading the (factories|tasks)|not built yet/],
  ["unavailable", "main", /The control room's server does not answer/],
];

/** The text of a part that is seen: a word that only keeps its place is left out. */
const seen = (page: Page, part: string) =>
  page.evaluate<string>(
    `(() => { const part = document.querySelector('${part}'); return part === null ? '' : part.innerText.replace(/\\s+/g, ' ').trim(); })()`,
  );

/**
 * The made-up frame has no answer for what the page inside it asks, and the page asks a second
 * time a second later: here the frame is what is read, and that read is not waited for.
 */
const FRAME_ALONE = { reading: true } as const;

/** What goes away by itself, the toast of a gate after 6 seconds: each scheme is read on a visit of its own. */
const PASSING = new Set(["gate-opens", "gates-open"]);

/** The state says itself in words, axe finds nothing, and nothing is wider than the page. */
async function saysSo(
  page: Page,
  picture: string,
  part: string,
  words: RegExp,
): Promise<void> {
  await expect.poll(() => seen(page, part), { timeout: 10_000 }).toMatch(words);
  await settled(page, FRAME_ALONE);
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({
    path: join(SHOTS, `next-shell-${picture}.png`),
  });
  await page.evaluate(AXE);
  const found = await page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
  expect(found).toEqual([]);
  expect(
    await page.evaluate<number>(
      "document.documentElement.scrollWidth - document.documentElement.clientWidth",
    ),
  ).toBe(0);
}

describe("every state of the frame", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (state, part, words) => {
      const address = `/workbench/shell?state=${state}`;
      const read = (page: Page, colorScheme: "light" | "dark") =>
        saysSo(page, `${state}-${colorScheme}`, part, words);
      if (PASSING.has(state)) {
        await on(address, (page) => read(page, "light"));
        await on(address, (page) => read(page, "dark"), {
          colorScheme: "dark",
        });
      } else
        await on(address, (page) =>
          inEachScheme(page, (colorScheme) => read(page, colorScheme)),
        );
    },
  );

  it("the workbench lists every one of them", async () => {
    await on("/workbench/shell", async (page) => {
      await page.getByRole("link", { name: "All states" }).click();
      const links = page.locator("a[href^='/workbench/shell?state=']");
      await links.first().waitFor();
      const listed = await links.evaluateAll((all) =>
        all.map((link) => link.getAttribute("href")?.split("=")[1]),
      );
      expect(listed).toEqual(STATES.map(([state]) => state));
    });
  });
});
