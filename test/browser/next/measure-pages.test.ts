/**
 * The Benchmarks and the Scorers pages in a real browser: each state of them over the made-up
 * server (`/workbench/shell?state=<page>/<id>`), in light and in dark, where axe finds nothing;
 * what opens in place; the file Export CSV hands out; and over the fixture home, the way from a
 * list to one of its things and back, and numbers that change over the live stream, which move
 * nothing. Every test ends by checking that the policy was not violated and that every request was
 * a GET (`shell-support.ts`). Each state is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type {
  MeasureResponse,
  ScorerRowView,
} from "../../../src/ui/server/api-types.js";
import { appendError, taskId } from "../app/support-tasks.js";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [page: string, state: string, words: RegExp][] = [
  ["scorers", "three", /Overall pass rate\s+84\s*%/],
  ["scorers", "none", /This factory has no scorer yet/],
  ["scorers", "never-scored", /No scorer has a verdict yet/],
  ["scorers", "many", /Scorer 8/],
  ["scorers", "long-names", /does-not-fit|a-name-that/i],
  ["scorers", "fields-absent", /Improving scorers\s+Not recorded/],
  ["scorers", "one", /Cohen's kappa\s+0\.71/],
  ["scorers", "one-not-validated", /12 labelled pairs, 75% agreement/],
  ["scorers", "one-no-record", /No agreement record yet/],
  ["scorers", "one-never-scored", /This scorer has given no verdict yet/],
  ["scorers", "one-long-names", /All scorers/],
  ["scorers", "one-fields-absent", /Latest verdicts/],
  ["scorers", "one-unknown", /This factory has no scorer no-such-scorer/],
  ["scorers", "cannot-be-read", /answer about the scorers cannot be read/],
  ["scorers", "loading", /Loading the scorers/],
  ["scorers", "unavailable", /answer about the scorers cannot be read/],
  ["benchmarks", "runs", /b-k3m9qa\s+Checkout changes\s+Written/],
  ["benchmarks", "no-run", /No benchmark has run in this factory yet/],
  ["benchmarks", "no-suite", /No benchmark has run in this factory yet/],
  ["benchmarks", "many", /1 to 20 of 60 rows/],
  ["benchmarks", "long-names", /b-longnames/],
  ["benchmarks", "fields-absent", /b-k3m9qa/],
  ["benchmarks", "result", /Trials that ran\s+36 of 36/],
  ["benchmarks", "result-gaps", /Not drawn: balanced \(no trial of it ran\)/],
  ["benchmarks", "result-seven", /2 more, not drawn: see the table/],
  ["benchmarks", "result-long-names", /Trials that ran\s+36 of 36/],
  ["benchmarks", "result-unreadable", /Run b-x4hn8s cannot be shown/],
  ["benchmarks", "result-elsewhere", /No benchmark run of this factory/],
  ["benchmarks", "cannot-be-read", /about the benchmarks cannot be read/],
  ["benchmarks", "loading", /Loading the benchmarks/],
  ["benchmarks", "unavailable", /about the benchmarks cannot be read/],
];

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

const stateOf = (page: string, state: string) =>
  `/workbench/shell?state=${page}/${state}`;

const mainText = (page: Page) => page.locator("main").innerText();

/** What a person can press in the page that is not off, and the cursor over each that is no hand. */
const NOT_A_HAND = `[...document.querySelectorAll('main a[href], main button:not(:disabled):not([aria-disabled="true"]), main [role="tab"]:not([aria-disabled="true"]), main summary')]
  .filter((e) => getComputedStyle(e).cursor !== 'pointer')
  .map((e) => e.tagName + ' ' + e.textContent.trim().slice(0, 40))`;

describe("every state of the Benchmarks and the Scorers pages", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(STATES)(
      `%s/%s (${colorScheme}): it says so, axe finds nothing, and no policy is broken`,
      async (name, state, words) => {
        await on(
          stateOf(name, state),
          async (page) => {
            // High enough to see the whole page in the picture.
            await page.setViewportSize({ width: 1332, height: 2400 });
            await expect
              .poll(() => mainText(page), { timeout: 20_000 })
              .toMatch(words);
            await settled(page);
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `next-${name}-${state}-${colorScheme}.png`),
            });
            expect(await axeFinds(page)).toEqual([]);
            // The window and the page area are no wider than they are seen.
            const wider = await page.evaluate<number[]>(
              "[document.documentElement, document.querySelector('main')].map((e) => e.scrollWidth - e.clientWidth)",
            );
            expect(wider.filter((width) => width > 0)).toEqual([]);
            expect(await page.evaluate<string[]>(NOT_A_HAND)).toEqual([]);
          },
          { colorScheme },
        );
      },
    );
});

/** What is behind a button of the pages: a popover, by its title, and the command in it. */
const POPOVERS = [
  ["scorers", "three", "Score a task", "Score a task", "ofs score <task>"],
  [
    "scorers",
    "one-no-record",
    "How to validate",
    "Validate this scorer",
    "ofs score agreement triage-clarity --labels <file>",
  ],
  ["benchmarks", "runs", "Run a suite", "Run a suite", "ofs bench <suite>"],
  [
    "benchmarks",
    "result",
    "Run again",
    "Run the suite again",
    "ofs bench checkout",
  ],
] as const;

/** A tab of a page, and what is under it. */
const TABS = [
  ["scorers", "one", "Config", /Rubric digest/],
  ["scorers", "one-fields-absent", "Config", /files could not be read/],
  ["benchmarks", "runs", "Suites", /ofs bench checkout/],
  ["benchmarks", "fields-absent", "Suites", /files could not be read/],
  ["benchmarks", "long-names", "Suites", /Checks/],
] as const;

describe.each(["light", "dark"] as const)("opened in place (%s)", (scheme) => {
  it.each(POPOVERS)(
    "%s/%s: %s opens a popover with the command, and axe finds nothing",
    async (name, state, button, title, command) => {
      await on(
        stateOf(name, state),
        async (page) => {
          await page.getByRole("button", { name: button }).click();
          const popover = page.getByRole("dialog", { name: title });
          await popover.waitFor();
          await expect
            .poll(() =>
              page.evaluate<string>(
                "getComputedStyle(document.querySelector('.kit-popover')).opacity",
              ),
            )
            .toBe("1");
          expect(await popover.innerText()).toContain(command);
          await page.screenshot({
            path: join(
              SHOTS,
              `next-${name}-popover-${title.toLowerCase().replaceAll(" ", "-")}-${scheme}.png`,
            ),
          });
          expect(await axeFinds(page)).toEqual([]);
        },
        { colorScheme: scheme },
      );
    },
  );

  it.each(TABS)(
    "%s/%s: the tab %s shows what is under it, and axe finds nothing",
    async (name, state, tab, words) => {
      await on(
        stateOf(name, state),
        async (page) => {
          await page.setViewportSize({ width: 1332, height: 2000 });
          await page.getByRole("tab", { name: tab }).click();
          await expect.poll(() => mainText(page)).toMatch(words);
          await settled(page);
          await page.screenshot({
            path: join(
              SHOTS,
              `next-${name}-${state}-${tab.toLowerCase()}-${scheme}.png`,
            ),
          });
          expect(await axeFinds(page)).toEqual([]);
          const wider = await page.evaluate<number>(
            "document.querySelector('main').scrollWidth - document.querySelector('main').clientWidth",
          );
          expect(wider).toBeLessThanOrEqual(0);
          expect(await page.evaluate<string[]>(NOT_A_HAND)).toEqual([]);
        },
        { colorScheme: scheme },
      );
    },
  );
});

it("what is not built yet is off, reached by keyboard, and says so", async () => {
  await on(stateOf("scorers", "one"), async (page) => {
    await page.getByRole("heading", { name: "PR quality" }).waitFor();
    const off = page.getByRole("button", { name: /New scorer/ });
    expect(await off.getAttribute("aria-disabled")).toBe("true");
    await off.focus();
    await page.getByRole("tooltip", { name: "Not built yet" }).waitFor();
    const cost = page.getByRole("tab", { name: /Daily cost/ });
    expect(await cost.getAttribute("aria-disabled")).toBe("true");
    await cost.click({ force: true });
    expect(
      await page
        .getByRole("tab", { name: "Pass rate" })
        .getAttribute("aria-selected"),
    ).toBe("true");
    const stat = page.getByRole("group", { name: "Scorer cost" });
    expect(await stat.getAttribute("aria-disabled")).toBe("true");
  });
});

it("Export CSV hands out a file of the trials shown, made in the page", async () => {
  await on(stateOf("benchmarks", "result-gaps"), async (page) => {
    await page.getByRole("button", { name: "Export CSV" }).waitFor();
    const asked: string[] = [];
    page.on("request", (request) => asked.push(request.url()));
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export CSV" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("b-p7wd2c.csv");
    const lines = readFileSync(await download.path(), "utf8").split("\r\n");
    expect(lines[0]).toBe(
      "run,suite,configuration,task,trial,outcome,ran,reason,duration_ms,cost_usd,judge",
    );
    // Thirty-six trials, and the file ends with a line break.
    expect(lines).toHaveLength(38);
    expect(lines[1]).toBe(
      'b-p7wd2c,checkout,high-quality,push-opt-in,1,pass,true,,412000,0.31,"pass, unvalidated"',
    );
    // A trial that did not run has no time and no cost: empty cells, not zeros.
    expect(lines).toContain(
      "b-p7wd2c,checkout,balanced,push-opt-in,1,error,false,the adapter reported an error on every turn,,,",
    );
    expect(asked).toEqual([]);
  });
});

it("under 900 wide the numbers stand two by two and the cards one under the other", async () => {
  await on(stateOf("scorers", "three"), async (page) => {
    await page.setViewportSize({ width: 899, height: 1600 });
    await page.getByRole("group", { name: "Verdicts" }).waitFor();
    await settled(page);
    await page.screenshot({ path: join(SHOTS, "next-scorers-three-899.png") });
    const stats = await boxesOf(page, "main .ofs-stat");
    expect(new Set(stats.map(({ x }) => Math.round(x))).size).toBe(2);
    const wider = await page.evaluate<number>(
      "document.documentElement.scrollWidth - document.documentElement.clientWidth",
    );
    expect(wider).toBe(0);
  });
});

type Box = Record<"x" | "y" | "width" | "height", number>;

/** The box of everything in the page that the selector names. */
function boxesOf(page: Page, selector: string): Promise<Box[]> {
  return page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );
}

/** Every card, number, chart, table and row of the page. */
const boxes = (page: Page) =>
  boxesOf(
    page,
    "main section, main .ofs-stat, main .ofs-chart, main .ofs-chart-plot, main table, main tr, main [role=tablist]",
  );

const WEEKS = 12;

/** A scorer of the factory with ten verdicts shown, whose numbers are `times` what they were. */
function scorerOf(id: string, slug: string, times: number): ScorerRowView {
  const weekly = Array.from({ length: WEEKS }, (_, week) => {
    const verdicts = (10 + week) * times;
    const passed = Math.round(verdicts * (times === 1 ? 0.6 : 0.9));
    return {
      from: new Date(Date.UTC(2026, 0, 1 + week * 7)).toISOString(),
      verdicts,
      passed,
      passRate: passed / verdicts,
    };
  });
  const verdicts = weekly.reduce((sum, week) => sum + week.verdicts, 0);
  const passed = weekly.reduce((sum, week) => sum + week.passed, 0);
  return {
    factory: { id, name: "storefront" },
    slug,
    name: slug,
    validated: false,
    state: "no agreement record yet",
    verdicts,
    passed,
    passRate: passed / verdicts,
    last: Array.from({ length: 10 }, (_, at) => ({
      taskId: `t-scored${at}`,
      target: "worker implementer",
      label: times === 1 ? "solid" : "wrong",
      passed: times === 1,
      reason: "As the rubric says.",
      at: new Date(Date.UTC(2026, 2, 1, at)).toISOString(),
    })),
    weekly,
  };
}

/** The page over the fixture home, whose answer about the scorers has other numbers once `now` was called. */
async function onChanging(
  search: string,
  body: (page: Page, now: () => void) => Promise<void>,
): Promise<void> {
  let times = 1;
  const id = () => factory("storefront");
  await on(
    `/${id()}/scorers${search}`,
    async (page) => {
      await page.getByRole("group", { name: "Verdicts" }).waitFor();
      await settled(page);
      await body(page, () => {
        times = 100;
        appendError(served(), taskId(served(), "waiting"), "something new");
      });
    },
    {
      before: async (page) => {
        await page.route("**/api/measure?*", async (route) => {
          const json: MeasureResponse = {
            now: new Date().toISOString(),
            factories: [],
            scorers: ["first", "second", "third"].map((slug) =>
              scorerOf(id(), slug, times),
            ),
            runs: [],
            suites: [],
          };
          await route.fulfill({ json });
        });
      },
    },
  );
}

describe("over the fixture home", () => {
  it("numbers that change over the live stream move no card of the list of scorers", async () => {
    await onChanging("", async (page, now) => {
      const was = await boxes(page);
      // Four numbers, the chart, three cards and the group they are in, at the least.
      expect(was.length).toBeGreaterThan(9);
      const text = await mainText(page);
      expect(text).toMatch(/Verdicts\s+558/);
      now();
      await expect.poll(() => mainText(page)).toMatch(/Verdicts\s+55,800/);
      expect(await boxes(page)).toEqual(was);
    });
  });

  it("nor any part of one scorer, whose verdicts are others", async () => {
    await onChanging("?scorer=first", async (page, now) => {
      await page.getByRole("table", { name: "Latest verdicts" }).waitFor();
      await settled(page);
      const was = await boxes(page);
      expect(was.length).toBeGreaterThan(18);
      expect(await mainText(page)).toMatch(/Verdicts\s+186/);
      now();
      await expect.poll(() => mainText(page)).toMatch(/Verdicts\s+18,600/);
      await expect.poll(() => mainText(page)).toMatch(/wrong/);
      expect(await boxes(page)).toEqual(was);
    });
  });

  it("a scorer is opened from its card and what its file says is read; the way back leads to the list", async () => {
    const docs = factory("docs-site");
    await on(`/${docs}/scorers`, async (page) => {
      const card = page.getByRole("region", { name: "Docs quality" });
      await card.getByRole("link", { name: "Open" }).click();
      await expect
        .poll(() => new URL(page.url()).search)
        .toBe("?scorer=docs-quality");
      await page.getByRole("table", { name: "Latest verdicts" }).waitFor();
      expect(await mainText(page)).toMatch(/Validated/);
      await page.getByRole("tab", { name: "Config" }).click();
      await expect.poll(() => mainText(page)).toMatch(/Rubric digest/);
      expect(await axeFinds(page)).toEqual([]);
      await page.getByRole("link", { name: "All scorers" }).click();
      await expect.poll(() => new URL(page.url()).search).toBe("");
      await page.getByRole("region", { name: "Clarity" }).waitFor();
      // The browser's own way back leads to the scorer again.
      await page.goBack();
      await page.getByRole("table", { name: "Latest verdicts" }).waitFor();
    });
  });

  it("a run is opened from the list by keyboard and its result is read; the suites are the factory's files", async () => {
    const docs = factory("docs-site");
    await on(`/${docs}/benchmarks`, async (page) => {
      const table = page.getByRole("table", { name: "Benchmark runs" });
      const run = table.getByRole("link").first();
      const id = await run.innerText();
      await run.focus();
      await page.keyboard.press("Enter");
      await expect.poll(() => new URL(page.url()).search).toBe(`?run=${id}`);
      await page.getByRole("table", { name: "Trials" }).waitFor();
      const text = await mainText(page);
      expect(text).toMatch(/Trials that ran\s+5 of 6/);
      expect(text).toMatch(/Not drawn: fast/);
      // What a provider said is text: the fixture's markup in it is not run.
      expect(await page.locator("main script, main img").count()).toBe(0);
      expect(await axeFinds(page)).toEqual([]);
      await page.getByRole("link", { name: "All runs" }).click();
      await table.waitFor();
      await page.getByRole("tab", { name: "Suites" }).click();
      await page.getByRole("table", { name: "Tasks of Smoke" }).waitFor();
      expect(await mainText(page)).toMatch(/ofs bench smoke/);
    });
  });

  it("a factory with no scorer and no suite says how each is made", async () => {
    const shop = factory("storefront");
    await on(`/${shop}/benchmarks`, async (page) => {
      await page
        .getByText("No benchmark has run in this factory yet.")
        .waitFor();
    });
  });
});
