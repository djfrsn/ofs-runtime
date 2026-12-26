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
import { appendError, taskId } from "./fixture.js";
import { SHOTS } from "../helpers.js";
import { pathOf, servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** The fullest, the longest and the empty states, and those drawn in a way of their own. The page's own tests open the others. */
const STATES: [state: string, words: RegExp][] = [
  ["nothing-waiting", /Nothing waiting on you/],
  ["one-of-each", /Gate ship: Ship this change\?/],
  ["many-waiting", /50\s+waiting/],
  ["no-factory", /No factory is registered on this machine/],
  ["six-factories", /design-kit/],
  ["runner-not-running", /Runner not running/],
  ["long-names", /with-a-name-that-does-not-fit/],
  ["fields-absent", /Held tasks: not available/],
  ["numbers-not-available", /Nothing waiting on you/],
  ["retry", /search-index/],
  ["loading", /Loading the runner/],
  ["unavailable", /The control room's server does not answer/],
];

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

describe("every state of the Dashboard", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (state, words) => {
      await on(`/workbench/shell?state=dashboard/${state}`, (page) =>
        inEachScheme(page, async (colorScheme) => {
          // High enough to see the whole page in the picture.
          await page.setViewportSize({ width: 1280, height: 1900 });
          await expect
            .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
            .toMatch(words);
          // A state that is loading keeps its read open, by design.
          await settled(page, { reading: /loading$|awaited$/.test(state) });
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(SHOTS, `next-dashboard-${state}-${colorScheme}.png`),
          });
          expect(await axeFinds(page)).toEqual([]);
          // The window, the page area, the top bar and the list are no wider than they are seen.
          const wider = await page.evaluate<number[]>(
            "[document.documentElement, ...document.querySelectorAll('main, .shell-top, .ofs-rows')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
        }),
      );
    },
  );
});

describe("the parts of a factory's card", () => {
  it("the count Blocked is reached by the keyboard after Queued, and axe finds nothing", async () => {
    await on("/workbench/shell?state=dashboard/as-listed", async (page) => {
      const card = page.getByRole("region", { name: "storefront" });
      const blocked = card.getByRole("link", { name: /^Blocked/ });
      await card.getByRole("link", { name: /^Queued/ }).focus();
      await page.keyboard.press("Tab");
      expect(await blocked.evaluate((e) => e.matches(":focus-visible"))).toBe(
        true,
      );
      expect(await axeFinds(page)).toEqual([]);
    });
  });
});

/** What is behind a button of the Dashboard: a popover, by its title. */
const POPOVERS = [
  ["Change", "Parallel tasks", "change"],
  ["Start runner", "Start the runner", "start"],
] as const;

describe.each(["light", "dark"] as const)("opened in place (%s)", (scheme) => {
  it.each(POPOVERS)(
    "%s opens a popover, and axe finds nothing",
    async (button, title, file) => {
      await on(
        "/workbench/shell?state=dashboard/runner-not-running",
        async (page) => {
          await page.getByRole("button", { name: button }).click();
          // It is there before it has begun to fade in.
          await page.getByRole("dialog", { name: title }).waitFor();
          await expect
            .poll(() =>
              page.evaluate<string>(
                "getComputedStyle(document.querySelector('.kit-popover')).opacity",
              ),
            )
            .toBe("1");
          await page.screenshot({
            path: join(SHOTS, `next-dashboard-popover-${file}-${scheme}.png`),
          });
          expect(await axeFinds(page)).toEqual([]);
        },
        { colorScheme: scheme },
      );
    },
  );

  it("the factories that cannot be shown say why, and axe finds nothing", async () => {
    await on(
      "/workbench/shell?state=dashboard/cannot-be-shown",
      async (page) => {
        const why = page.getByText(/written by a newer version/);
        await page.getByText("1 factory can't be shown").waitFor();
        expect(await why.isVisible()).toBe(false);
        await page.getByText("1 factory can't be shown").click();
        await why.waitFor();
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-dashboard-why-${scheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
      },
      { colorScheme: scheme },
    );
  });
});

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

/** Every heading, card and row of the page, and the lines and the banners of a card. */
const boxes = (page: Page) =>
  boxesOf(
    page,
    `main h2, main section, main hr, .ofs-counts, .ofs-banner, .ofs-rows-one, ${ROWS}`,
  );

const endOf = ({ y, height }: Box) => y + height;

it("in a window 1332 by 836 the runner, the Inbox and the first of six factories are seen, one under the other", async () => {
  await on("/workbench/shell?state=dashboard/six-factories", async (page) => {
    await page.setViewportSize({ width: 1332, height: 836 });
    await page
      .locator("main")
      .getByRole("heading", { name: "Factories", exact: true })
      .waitFor();
    await settled(page);
    await page.screenshot({
      path: join(SHOTS, "next-dashboard-six-factories-1332.png"),
    });
    const [[runner], [needs], [healthy]] = await Promise.all([
      boxesOf(page, 'main [data-look="line"]'),
      boxesOf(page, 'main section[data-look="list"]'),
      boxesOf(page, 'main section[data-look="thing"]'),
    ]);
    if (!runner || !needs || !healthy) throw new Error("they are drawn");
    expect(needs.y).toBeGreaterThanOrEqual(endOf(runner));
    expect(healthy.y).toBeGreaterThanOrEqual(endOf(needs));
    expect(endOf(healthy)).toBeLessThanOrEqual(836);
  });
});

it("under 900 wide what stands beside a task's name goes under it", async () => {
  await on("/workbench/shell?state=dashboard/one-of-each", async (page) => {
    await page.setViewportSize({ width: 899, height: 836 });
    await page.locator('.ofs-rows[data-narrow="true"]').waitFor();
    await settled(page);
    await page.screenshot({
      path: join(SHOTS, "next-dashboard-one-of-each-899.png"),
    });
    const names = await boxesOf(page, ".ofs-rows-text");
    const facts = await boxesOf(page, ".ofs-rows-facts");
    for (const [at, name] of names.entries())
      expect(facts[at]?.y).toBeGreaterThanOrEqual(name.y + name.height);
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
        .poll(() => page.locator("main").innerText())
        .toMatch(/Live · updated/);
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

/** Tab until a row of the Inbox has the focus, and where that row leads. */
async function tabToRow(page: Page): Promise<string> {
  for (let stops = 0; stops < 60 && (await focusedRow(page)) === ""; stops += 1)
    await page.keyboard.press("Tab");
  const address = await focusedRow(page);
  expect(address).toMatch(/^\/[^/]+\/tasks\/t-[^/]+$/);
  return address;
}

describe("over the fixture home", () => {
  it("a row of the Inbox is reached and followed by keyboard to its task", async () => {
    await on(`/${factory("storefront")}/dashboard`, async (page) => {
      await page.locator(ROWS).first().waitFor();
      const address = await tabToRow(page);
      await page.keyboard.press("Enter");
      await expect.poll(() => pathOf(page)).toBe(address);
      // The page of the task: its name is the heading, under the way back to the list.
      await page.locator("main h1").waitFor();
      await page.locator("main").getByRole("link", { name: "Tasks" }).waitFor();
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
          if (card.listed !== undefined) {
            card.listed.failed += 100;
            card.listed.queued += 100;
          }
          card.completedWeek = 1_000;
          // A factory with a new problem has another card; a problem that is there changes its count.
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
          .toMatch(/Completed · 7 days\s+1,000/);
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
      // The row's button is off, and the keyboard reaches it and why. The pointer may rest on
      // another control that is off and show its tooltip too, so the first one is enough.
      await page.keyboard.press("Tab");
      await page
        .getByRole("tooltip", { name: "Not built yet" })
        .first()
        .waitFor();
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
