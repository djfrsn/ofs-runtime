/**
 * The Dashboard in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=dashboard/<id>`), in light and in dark, where axe finds nothing; and over
 * the fixture home, a row followed by keyboard, and what the live stream changes, which moves
 * nothing. Every test ends by checking that the policy was not violated and that every request was
 * a GET (`shell-support.ts`). Each state is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { OverviewResponse } from "../../../src/ui/server/api-types.js";
import { appendError, taskId } from "../app/support-tasks.js";
import { SHOTS } from "../helpers.js";
import { pathOf, servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["nothing-waiting", /Nothing needs you/],
  ["one-of-each", /Gate ship: Ship this change\?/],
  ["many-waiting", /50\s+waiting/],
  ["no-factory", /No factory is registered on this machine/],
  ["one-factory", /ofs register path\/to\/factory/],
  ["six-factories", /design-kit/],
  ["cannot-run", /Cannot run on this machine, 2 things to fix/],
  ["files-do-not-validate", /Files do not validate, 2 errors/],
  ["cannot-be-shown", /Cannot be shown/],
  ["runner-not-running", /Runner not running/],
  ["long-names", /with-a-name-that-does-not-fit/],
  ["fields-absent", /Held tasks: not available/],
  ["loading", /Loading the runner/],
  ["unavailable", /The control room's server does not answer/],
];

describe("every state of the Dashboard", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(STATES)(
      `%s (${colorScheme}): it says so, axe finds nothing, and no policy is broken`,
      async (state, words) => {
        await on(
          `/workbench/shell?state=dashboard/${state}`,
          async (page) => {
            // High enough to see the whole page in the picture.
            await page.setViewportSize({ width: 1280, height: 1900 });
            await expect
              .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
              .toMatch(words);
            await settled(page);
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `next-dashboard-${state}-${colorScheme}.png`),
            });
            await page.evaluate(AXE);
            const found = await page.evaluate<string[]>(
              "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
            );
            expect(found).toEqual([]);
            // The window, the page area and the list are no wider than they are seen.
            const wider = await page.evaluate<number[]>(
              "[document.documentElement, ...document.querySelectorAll('main, .ofs-rows')].map((e) => e.scrollWidth - e.clientWidth)",
            );
            expect(wider.filter((width) => width > 0)).toEqual([]);
          },
          { colorScheme },
        );
      },
    );
});

it.each(["light", "dark"] as const)(
  "the runner's commands open behind How (%s), and axe finds nothing",
  async (colorScheme) => {
    await on(
      "/workbench/shell?state=dashboard/nothing-waiting",
      async (page) => {
        await page.getByRole("button", { name: "How" }).click();
        await page.getByRole("dialog", { name: "The runner" }).waitFor();
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-dashboard-how-${colorScheme}.png`),
        });
        await page.evaluate(AXE);
        const found = await page.evaluate<string[]>(
          "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
        );
        expect(found).toEqual([]);
      },
      { colorScheme },
    );
  },
);

const ROWS = ".ofs-rows-link";

type Box = Record<"x" | "y" | "width" | "height", number>;

/** The box of everything in the page that the selector names. */
const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

/** Every heading, row and card of the page, and every line of a card. */
const boxes = (page: Page) =>
  boxesOf(page, `main h2, main section, main section p, ${ROWS}`);

describe("the size of the page", () => {
  const cards = (page: Page) => boxesOf(page, "main section");

  it("six healthy factories at 1332 by 836: Needs you and the first row of cards are in the window", async () => {
    await on("/workbench/shell?state=dashboard/six-factories", async (page) => {
      await page.setViewportSize({ width: 1332, height: 836 });
      await page.getByRole("heading", { name: "design-kit" }).waitFor();
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, "next-dashboard-six-factories-1332.png"),
      });
      const heading = await page
        .getByRole("heading", { name: "Needs you" })
        .boundingBox();
      if (heading === null) throw new Error("the heading is not drawn");
      const [first, second, third, fourth] = await cards(page);
      if (!first || !second || !third || !fourth)
        throw new Error("there are fewer than four cards");
      expect(heading.y).toBeGreaterThanOrEqual(0);
      expect(heading.y + heading.height).toBeLessThan(first.y);
      expect([second.y, third.y]).toEqual([first.y, first.y]);
      expect(fourth.y).toBeGreaterThan(first.y);
      for (const { y, height } of [first, second, third]) {
        expect(height).toBeLessThanOrEqual(160);
        expect(y + height).toBeLessThanOrEqual(836);
      }
    });
  });

  it.each([
    [1332, 3],
    [1099, 2],
    [699, 1],
  ])("in a window %i wide %i cards stand in a row", async (width, count) => {
    await on("/workbench/shell?state=dashboard/six-factories", async (page) => {
      await page.setViewportSize({ width, height: 836 });
      await page.getByRole("heading", { name: "design-kit" }).waitFor();
      await expect
        .poll(async () => {
          const all = await cards(page);
          return all.filter(({ y }) => y === all[0]?.y).length;
        })
        .toBe(count);
    });
  });
});

/** The page over the fixture home, whose overview `change` alters once `now` was called. */
async function onChanging(
  change: (overview: OverviewResponse) => void,
  body: (page: Page, now: () => void) => Promise<void>,
): Promise<void> {
  let changed = false;
  await on(
    `/${factory("storefront")}/dashboard`,
    async (page) => {
      await page.locator(ROWS).first().waitFor();
      await expect
        .poll(() => page.locator(".shell-live").innerText())
        .toMatch(/Live/);
      await settled(page);
      await body(page, () => {
        changed = true;
        appendError(served(), taskId(served(), "waiting"), "something new");
      });
    },
    {
      before: async (page) => {
        await page.route("**/api/overview", async (route) => {
          const response = await route.fetch();
          const overview: OverviewResponse = await response.json();
          if (changed) change(overview);
          await route.fulfill({ response, json: overview });
        });
      },
    },
  );
}

/** A gate that opened after every other. */
function gateOpens(overview: OverviewResponse): void {
  const [gate] = overview.gates;
  if (gate === undefined) throw new Error("the fixture has no open gate");
  overview.gates.push({
    ...gate,
    id: "g-new",
    taskId: "t-new",
    name: "gift-message",
    openedAt: "2099-01-01T00:00:00.000Z",
  });
}

/** Where the row leads that has the keyboard's focus; "" when none has it. */
const focusedRow = (page: Page) =>
  page.evaluate<string>(
    `document.activeElement?.closest('${ROWS}') ? document.activeElement.getAttribute('href') : ''`,
  );

/** Tab until a row of Needs you has the focus, and where that row leads. */
async function tabToRow(page: Page): Promise<string> {
  for (let stops = 0; stops < 60 && (await focusedRow(page)) === ""; stops += 1)
    await page.keyboard.press("Tab");
  const address = await focusedRow(page);
  expect(address).toMatch(/^\/[^/]+\/tasks\/t-[^/]+$/);
  return address;
}

describe("over the fixture home", () => {
  it("a row of Needs you is reached and followed by keyboard to its task", async () => {
    await on(`/${factory("storefront")}/dashboard`, async (page) => {
      await page.locator(ROWS).first().waitFor();
      const address = await tabToRow(page);
      await page.keyboard.press("Enter");
      await expect.poll(() => pathOf(page)).toBe(address);
      await page
        .getByRole("heading", {
          level: 1,
          name: `Task ${address.split("/")[3]}`,
        })
        .waitFor();
    });
  });

  it("a count that changes over the live stream moves no row and no card", async () => {
    await onChanging(
      (overview) => {
        overview.queued += 1_000;
        for (const card of overview.factories) {
          card.openGates += 100;
          card.counts.completed += 1_000;
          card.counts.failed += 100;
          card.completedWeek = 1_000;
          // A problem that is new adds its line to the card; one that is there changes its count.
          if ((card.thingsToFix ?? 0) > 0) card.thingsToFix = 12;
        }
      },
      async (page, now) => {
        const was = await boxes(page);
        // Two headings, the rows, and the cards with their lines, at the least.
        expect(was.length).toBeGreaterThan(8);
        const text = await page.locator("main").innerText();
        now();
        await expect
          .poll(() => page.locator("main").innerText())
          .toMatch(/1,000 completed in 7 days/);
        expect(await page.locator("main").innerText()).not.toBe(text);
        expect(await boxes(page)).toEqual(was);
      },
    );
  });

  it("a row that arrives moves nothing while the pointer is at a row, and is shown when it leaves", async () => {
    await onChanging(gateOpens, async (page, now) => {
      const row = page.locator(ROWS).first();
      const pointed = await row.innerText();
      const was = await boxes(page);
      await row.hover();
      now();
      await page.getByText("1 change is shown when you move away").waitFor();
      expect(await row.innerText()).toBe(pointed);
      expect(await boxes(page)).toEqual(was);
      await page.mouse.move(0, 0);
      await expect.poll(() => row.innerText()).toMatch(/gift-message/);
    });
  });

  it("a row that arrives waits while the keyboard goes from row to row, until it leaves the list", async () => {
    await onChanging(gateOpens, async (page, now) => {
      const rows = page.locator(ROWS);
      const note = page.getByText("1 change is shown when you move away");
      const first = await tabToRow(page);
      const were = await rows.allInnerTexts();
      expect(were.length).toBeGreaterThan(1);
      now();
      await note.waitFor();
      await page.keyboard.press("Tab");
      expect(await focusedRow(page)).toMatch(/\/tasks\/t-/);
      expect(await focusedRow(page)).not.toBe(first);
      expect(await rows.allInnerTexts()).toEqual(were);
      expect(await note.isVisible()).toBe(true);
      const inList = () =>
        page.evaluate<boolean>(
          "document.activeElement?.closest('.ofs-rows') !== null",
        );
      for (let stops = 0; stops < 20 && (await inList()); stops += 1)
        await page.keyboard.press("Tab");
      await expect.poll(() => rows.first().innerText()).toMatch(/gift-message/);
    });
  });
});
