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
  ["scorers", "three", /Overall pass rate[\s\S]{0,40}84\s*%/],
  ["scorers", "none", /This factory has no scorer yet/],
  ["scorers", "never-scored", /No scorer has a verdict yet/],
  ["scorers", "many", /scored tasks; 8 scorers/],
  ["scorers", "long-names", /scored tasks; 2 scorers/],
  ["scorers", "fields-absent", /The server does not count the tasks/],
  ["scorers", "one", /Kappa 0\.71/],
  ["scorers", "one-not-validated", /With you on 12 labelled · unvalidated/],
  ["scorers", "one-no-record", /No agreement record yet/],
  ["scorers", "one-never-scored", /0 tasks scored in 12 weeks/],
  ["scorers", "one-long-names", /Scored tasks/],
  ["scorers", "one-fields-absent", /338 verdicts, all time/],
  ["scorers", "one-unknown", /This factory has no scorer no-such-scorer/],
  ["scorers", "cannot-be-read", /answer about the scorers cannot be read/],
  ["scorers", "loading", /Loading the scorers/],
  ["scorers", "unavailable", /server does not answer/],
  ["benchmarks", "runs", /b-k3m9qa\s+Succeeded/],
  ["benchmarks", "second-suite", /2 of 2 suites/],
  ["benchmarks", "no-run", /This suite has not been run yet/],
  ["benchmarks", "no-suite", /declares no benchmark suite, and none has run/],
  ["benchmarks", "many", /1 to 20 of 60 rows/],
  ["benchmarks", "long-names", /b-longnames/],
  ["benchmarks", "fields-absent", /1 of 1 suite/],
  ["benchmarks", "result", /Completed trials\s+36 \/ 36 · 8 timed out/],
  ["benchmarks", "result-gaps", /Not drawn: balanced \(no trial of it ran\)/],
  ["benchmarks", "result-seven", /2 more, not drawn: see the table/],
  ["benchmarks", "result-long-names", /Completed trials\s+36 \/ 36/],
  ["benchmarks", "result-unreadable", /Run b-x4hn8s cannot be shown/],
  ["benchmarks", "result-elsewhere", /No benchmark run of this factory/],
  ["benchmarks", "cannot-be-read", /about the benchmarks cannot be read/],
  ["benchmarks", "loading", /Loading the benchmarks/],
  ["benchmarks", "unavailable", /server does not answer/],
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
  ["benchmarks", "runs", "Run", "Run this suite", "ofs bench checkout"],
  ["benchmarks", "no-suite", "Run", "Run this suite", "ofs bench <suite>"],
  ["benchmarks", "second-suite", "Run", "Run this suite", "ofs bench smoke"],
  [
    "benchmarks",
    "result",
    "Re-run",
    "Run the suite again",
    "ofs bench checkout",
  ],
] as const;

/** A tab of a page, and what is under it. */
const TABS = [
  ["scorers", "one", "Config", /# Rubric/],
  ["scorers", "one-fields-absent", "Config", /does not send the text/],
  ["benchmarks", "runs", "Tasks", /example-org\/storefront @ 3f2a9c1/],
  ["benchmarks", "runs", "Config", /benchmarks\/checkout\/suite\.yaml/],
  ["benchmarks", "fields-absent", "Tasks", /do not declare this suite/],
  ["benchmarks", "long-names", "Config", /Configurations live in/],
] as const;

describe.each(["light", "dark"] as const)("opened in place (%s)", (scheme) => {
  it.each(POPOVERS)(
    "%s/%s: %s opens a popover with the command, and axe finds nothing",
    async (name, state, button, title, command) => {
      await on(
        stateOf(name, state),
        async (page) => {
          await page.getByRole("button", { name: button, exact: true }).click();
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
          await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
          await expect.poll(() => mainText(page)).toMatch(words);
          await settled(page);
          await page.screenshot({
            path: join(
              SHOTS,
              `next-${name}-${state}-${tab.toLowerCase().replaceAll(" ", "-")}-${scheme}.png`,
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
    await page.getByRole("heading", { name: "pr-quality" }).waitFor();
    const off = page.getByRole("button", { name: /Open in editor/ }).first();
    expect(await off.getAttribute("aria-disabled")).toBe("true");
    await off.focus();
    await page.getByRole("tooltip", { name: "Not built yet" }).waitFor();
    const cost = page.getByRole("button", { name: /Daily cost/ });
    expect(await cost.getAttribute("aria-disabled")).toBe("true");
    await cost.click({ force: true });
    expect(
      await page
        .getByRole("button", { name: "Pass rate" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    const stat = page.getByRole("group", { name: "All-time scorer cost" });
    expect(await stat.getAttribute("aria-disabled")).toBe("true");
    // The filter of the scored tasks is pressed, and shows the tasks that failed only.
    await page.getByRole("button", { name: /^Fail/ }).click();
    const table = page.getByRole("table", { name: "Scored tasks" });
    await expect.poll(() => table.innerText()).not.toMatch(/Pass/);
  });
});

it("another suite is chosen from the menu", async () => {
  await on(stateOf("benchmarks", "runs"), async (page) => {
    await page.getByRole("button", { name: /Checkout changes/ }).click();
    await page.getByRole("menuitemradio", { name: /Smoke/ }).click();
    // The workbench keeps the address of its state: what the page shows says which suite it is.
    await expect.poll(() => mainText(page)).toMatch(/2 of 2 suites/);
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
      "run,suite,configuration,task,trial,outcome,ran,reason,duration_ms,cost_usd,judge,timed_out",
    );
    // Thirty-six trials, and the file ends with a line break.
    expect(lines).toHaveLength(38);
    expect(lines[1]).toBe(
      'b-p7wd2c,checkout,high-quality,push-opt-in,1,pass,true,,412000,0.31,"pass, unvalidated",',
    );
    // A trial that did not run has no time and no cost: empty cells, not zeros.
    expect(lines).toContain(
      "b-p7wd2c,checkout,balanced,push-opt-in,1,error,false,the adapter reported an error on every turn,,,,",
    );
    // A font may still be on its way; nothing is asked of the server's API for the file.
    expect(asked.filter((url) => url.includes("/api/"))).toEqual([]);
  });
});

it("under 900 wide the numbers stand two by two and the cards one under the other", async () => {
  await on(stateOf("scorers", "three"), async (page) => {
    await page.setViewportSize({ width: 899, height: 1600 });
    await page.getByRole("group", { name: "Overall pass rate" }).waitFor();
    await settled(page);
    await page.screenshot({ path: join(SHOTS, "next-scorers-three-899.png") });
    const stats = await boxesOf(page, "main .ofs-kpi");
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
  // To a tenth of a pixel: the words of a tab that counts are a sixty-fourth wider or narrower
  // with other digits in them, which moves nothing a person can see.
  return page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      const tenth = (n) => Math.round(n * 10) / 10;
      return { x: tenth(x), y: tenth(y), width: tenth(width), height: tenth(height) };
    })`,
  );
}

/** Every card, number, chart, table, row and row of tabs of the page. */
const boxes = (page: Page) =>
  boxesOf(
    page,
    "main section, main .ofs-kpi, main .ofs-trend, main .ofs-trend-plot, main .ofs-link-card, main .ofs-run-card, main .ofs-scatter, main table, main tr, main [role=tablist], main h1, main h2",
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
  rest: string,
  body: (page: Page, now: () => void) => Promise<void>,
): Promise<void> {
  let times = 1;
  const id = () => factory("storefront");
  await on(
    `/${id()}/scorers${rest}`,
    async (page) => {
      await page
        .getByRole("group", { name: "Pass rate" })
        .or(page.getByRole("group", { name: "Overall pass rate" }))
        .first()
        .waitFor();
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
      expect(text).toMatch(/558\s+verdicts/);
      now();
      await expect.poll(() => mainText(page)).toMatch(/55,800\s+verdicts/);
      expect(await boxes(page)).toEqual(was);
    });
  });

  it("nor any part of one scorer, whose verdicts are others", async () => {
    await onChanging("/first", async (page, now) => {
      await page.getByRole("table", { name: "Scored tasks" }).waitFor();
      await settled(page);
      const was = await boxes(page);
      expect(was.length).toBeGreaterThan(18);
      expect(await mainText(page)).toMatch(/View all 186 \(all time\)/);
      now();
      await expect
        .poll(() => mainText(page))
        .toMatch(/View all 18,600 \(all time\)/);
      await expect.poll(() => mainText(page)).toMatch(/wrong/);
      expect(await boxes(page)).toEqual(was);
    });
  });

  it("a scorer is opened from its card and what its file says is read; the way back leads to the list", async () => {
    const docs = factory("docs-site");
    await on(`/${docs}/scorers`, async (page) => {
      // The whole card is the link, and the scorer has a place of its own in the address.
      await page.getByRole("link", { name: /^docs-quality/ }).click();
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe(`/${docs}/scorers/docs-quality`);
      await page.getByRole("table", { name: "Scored tasks" }).waitFor();
      expect(await mainText(page)).toMatch(/Validated/);
      // The top bar names where it is: the factory, the page, the scorer.
      expect(await page.locator("header").first().innerText()).toMatch(
        /Scorers[\s\S]*docs-quality/,
      );
      await page.getByRole("tab", { name: "Config" }).click();
      await expect
        .poll(() => mainText(page))
        .toMatch(/scorers\/docs-quality\/scorer\.md/);
      expect(await axeFinds(page)).toEqual([]);
      await page
        .locator("main")
        .getByRole("link", { name: "Scorers", exact: true })
        .click();
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe(`/${docs}/scorers`);
      await page.getByRole("link", { name: /^clarity/ }).waitFor();
      // The browser's own way back leads to the scorer again.
      await page.goBack();
      await page.getByRole("table", { name: "Scored tasks" }).waitFor();
    });
  });

  it("a run is opened from the list by keyboard and its result is read; the way back leads to its suite", async () => {
    const docs = factory("docs-site");
    await on(`/${docs}/benchmarks`, async (page) => {
      const table = page.getByRole("table", { name: "Benchmark runs" });
      const run = table.getByRole("link").first();
      const id = await run.innerText();
      await run.focus();
      await page.keyboard.press("Enter");
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe(`/${docs}/benchmarks/smoke/${id}`);
      await page.getByRole("table", { name: "Configurations" }).waitFor();
      const text = await mainText(page);
      expect(text).toMatch(/Completed trials\s+5 \/ 6/);
      // A configuration's row opens to its trials, and closes again.
      const opens = page.getByRole("button", { name: /^Open / }).first();
      await opens.click();
      await expect.poll(() => mainText(page)).toMatch(/Trials\s+\d+ \/ \d+/);
      expect(text).toMatch(/Not drawn: fast/);
      // What a provider said is text: the fixture's markup in it is not run.
      expect(await page.locator("main script, main img").count()).toBe(0);
      // The button of the file was off until the run was read: its colour has come to rest.
      await settled(page);
      expect(await axeFinds(page)).toEqual([]);
      await page.locator("main").getByRole("link", { name: "Smoke" }).click();
      await table.waitFor();
      expect(new URL(page.url()).pathname).toBe(`/${docs}/benchmarks/smoke`);
      await page.getByRole("tab", { name: /^Tasks/ }).click();
      await page.getByRole("table", { name: "Tasks of the suite" }).waitFor();
    });
  });

  it("a factory with no suite says what one is", async () => {
    const shop = factory("storefront");
    await on(`/${shop}/benchmarks`, async (page) => {
      await page
        .getByText(
          "This factory declares no benchmark suite, and none has run.",
        )
        .waitFor();
    });
  });
});
