/**
 * The Benchmarks and the Scorers pages in a real browser: each state of them over the made-up
 * server (`/workbench/shell?state=<page>/<id>`), in light and in dark, where axe finds nothing;
 * what opens in place; and the file Export CSV hands out. Over the fixture home:
 * `measure-pages-live.test.ts`. Every test ends by checking that the policy was not violated and that every request was
 * a GET (`shell-support.ts`). Each state is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { axeFinds, boxesOf, mainText } from "./measure-support.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const { on } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [page: string, state: string, words: RegExp][] = [
  ["scorers", "three", /Overall pass rate[\s\S]{0,40}78\s*%/],
  ["scorers", "none", /This factory has no scorer yet/],
  ["scorers", "never-scored", /No validated scorer has a verdict/],
  ["scorers", "many", /Over 8 validated of 8 scorers/],
  ["scorers", "long-names", /Over 1 validated of 2 scorers/],
  ["scorers", "fields-absent", /The server does not count the tasks/],
  ["scorers", "one", /Kappa 0\.71/],
  ["scorers", "one-not-validated", /5 of 10 agree with you/],
  ["scorers", "one-no-record", /no agreement record yet/],
  [
    "scorers",
    "one-never-scored",
    /Tasks graded\s+0\s[\s\S]*This scorer has scored no task yet/,
  ],
  ["scorers", "one-long-names", /Scored tasks/],
  ["scorers", "one-fields-absent", /313 tasks scored, all time/],
  ["scorers", "one-unknown", /This factory has no scorer no-such-scorer/],
  ["scorers", "label", /14 of 20 labelled[\s\S]*Task 15 of 20/],
  ["scorers", "label-read-only", /started with --read-only/],
  ["scorers", "label-done", /The walk is over: 20 samples have your label/],
  ["scorers", "label-too-few", /2 of the 20 its validation needs/],
  ["scorers", "label-nothing", /no verdict under its current rubric/],
  ["scorers", "label-long", /Task 15 of 20/],
  ["scorers", "label-unknown", /no scorer pr-quality to label/],
  ["scorers", "new", /scorers\/<name>\/scorer\.md[\s\S]*New file/],
  ["scorers", "new-filled", /scorers\/changelog-entry\/scorer\.md/],
  // A room that cannot publish is not told what publishing does.
  [
    "scorers",
    "new-read-only",
    /^(?![\s\S]*Publishing commits)[\s\S]*started with --read-only[\s\S]*ofs validate[\s\S]*shows the draft and changes nothing/,
  ],
  [
    "scorers",
    "new-delegate",
    /^(?![\s\S]*Publishing commits)[\s\S]*Only a person publishes a factory file[\s\S]*It cannot publish it/,
  ],
  ["scorers", "new-no-stages", /gives no stage to pick/],
  ["scorers", "new-long", /New scorer/],
  ["scorers", "cannot-be-read", /answer about the scorers cannot be read/],
  ["scorers", "loading", /Loading the scorers/],
  ["scorers", "unavailable", /server does not answer/],
  ["benchmarks", "runs", /b-k3m9qa\s+Succeeded/],
  [
    "benchmarks",
    "queued-runs",
    /Queued[\s\S]*Running[\s\S]*Cancelling[\s\S]*Cancelled/,
  ],
  ["benchmarks", "second-suite", /2 of 2 suites/],
  ["benchmarks", "no-run", /This suite has not been run yet/],
  ["benchmarks", "no-suite", /declares no benchmark suite, and none has run/],
  ["benchmarks", "many", /Runs\s+60/],
  ["benchmarks", "long-names", /b-longnames/],
  ["benchmarks", "fields-absent", /1 of 1 suite/],
  ["benchmarks", "result", /Completed trials\s+36 \/ 36 · 8 timed out/],
  ["benchmarks", "result-gaps", /Not drawn: balanced \(no trial of it ran\)/],
  [
    "benchmarks",
    "result-seven",
    /1 more, not drawn: the configurations are all in the table/,
  ],
  ["benchmarks", "result-long-names", /Completed trials\s+36 \/ 36/],
  ["benchmarks", "result-unreadable", /Run b-x4hn8s cannot be shown/],
  ["benchmarks", "result-going-on", /This run is running/],
  ["benchmarks", "run-queued", /Waiting: no place is free/],
  ["benchmarks", "run-going", /39 of 120[\s\S]*Cost so far/],
  ["benchmarks", "run-hurried", /39 of 120/],
  ["benchmarks", "run-delegate", /only a person starts, hurries or cancels/],
  ["benchmarks", "run-cancelling", /5 running trials finish/],
  ["benchmarks", "run-cancelled", /112 trials did not run/],
  ["benchmarks", "trials", /Trials[\s\S]*high-quality[\s\S]*fast/],
  ["benchmarks", "trials-of-one", /Trials of balanced/],
  ["benchmarks", "trial-failed", /The check unit-tests failed/],
  ["benchmarks", "trial-never", /cancelled by sam before this trial started/],
  ["benchmarks", "trial-running", /kept when it ends/],
  ["benchmarks", "trial-long-names", /Passed, with/],
  ["benchmarks", "result-elsewhere", /No benchmark run of this factory/],
  [
    "benchmarks",
    "verdict-winner",
    /Highest quality\s+high-quality[\s\S]*balanced: 24 points lower, for 46% of the cost/,
  ],
  [
    "benchmarks",
    "verdict-no-winner",
    /No clear winner[\s\S]*balanced better\s+Same\s+high-quality better/,
  ],
  [
    "benchmarks",
    "verdict-no-quality",
    /Overall is correctness alone: the judge that graded the trials is not validated/,
  ],
  ["benchmarks", "verdict-try-out", /No recommendation\s+This is a try-out/],
  [
    "benchmarks",
    "verdict-unknown-cost",
    /Not said: what balanced costs is not known for all of its trials/,
  ],
  ["benchmarks", "verdict-long-names", /No clear winner/],
  ["benchmarks", "new-run", /≈ \$7\.56[\s\S]*Queue benchmark run/],
  ["benchmarks", "new-run-partly", /leaves out 11 of 12 pairs/],
  ["benchmarks", "new-run-no-estimate", /Estimate\s+No estimate/],
  ["benchmarks", "new-run-twenty", /20 of 22 chosen/],
  ["benchmarks", "new-run-refused", /20 of 22 chosen/],
  ["benchmarks", "new-run-delegate", /foreman-bot is a delegate/],
  ["benchmarks", "new-run-long-names", /New benchmark run/],
  ["benchmarks", "new-run-no-suite", /declares no suite checkout/],
  ["benchmarks", "cannot-be-read", /about the benchmarks cannot be read/],
  ["benchmarks", "loading", /Loading the benchmarks/],
  ["benchmarks", "unavailable", /server does not answer/],
];

const stateOf = (page: string, state: string) =>
  `/workbench/shell?state=${page}/${state}`;

/** What a person can press in the page that is not off, and the cursor over each that is no hand. */
const NOT_A_HAND = `[...document.querySelectorAll('main a[href], main button:not(:disabled):not([aria-disabled="true"]), main [role="tab"]:not([aria-disabled="true"]), main summary')]
  .filter((e) => getComputedStyle(e).cursor !== 'pointer')
  .map((e) => e.tagName + ' ' + e.textContent.trim().slice(0, 40))`;

describe("every state of the Benchmarks and the Scorers pages", () => {
  it.each(STATES)(
    "%s/%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (name, state, words) => {
      await on(stateOf(name, state), (page) =>
        inEachScheme(page, async (colorScheme) => {
          // High enough to see the whole page in the picture.
          await page.setViewportSize({ width: 1332, height: 2400 });
          await expect
            .poll(() => mainText(page), { timeout: 20_000 })
            .toMatch(words);
          // A state that is loading keeps its read open, by design.
          await settled(page, { reading: state.endsWith("loading") });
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
        }),
      );
    },
  );
});

/** What is behind a button of the pages: a popover, by its title, and the command in it. */
const POPOVERS = [
  ["benchmarks", "no-suite", "Run", "Run this suite", "ofs bench <suite>"],
] as const;

/** A tab of a page, and what is under it. */
const TABS = [
  ["scorers", "one", "Config", /# Rubric/],
  ["scorers", "one-fields-absent", "Config", /files could not be read/],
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
        .getByRole("button", { name: "Pass rate", exact: true })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    const flagged = page.getByRole("button", { name: "Flagged" });
    expect(await flagged.getAttribute("aria-disabled")).toBe("true");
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
      "run,suite,configuration,task,trial,outcome,ran,reason,duration_ms,cost_usd,judge,timed_out,out_of_time",
    );
    // Thirty-six trials, and the file ends with a line break.
    expect(lines).toHaveLength(38);
    expect(lines[1]).toBe(
      "b-p7wd2c,checkout,high-quality,push-opt-in,1,pass,true,,412000,0.31,graded,,",
    );
    // A trial that did not run has no time and no cost: empty cells, not zeros.
    expect(lines).toContain(
      "b-p7wd2c,checkout,balanced,push-opt-in,1,error,false,the adapter reported an error on every turn,,,,,",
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
    const stats = await boxesOf(page, "main .ofs-score-kpi");
    expect(new Set(stats.map(({ x }) => Math.round(x))).size).toBe(2);
    const wider = await page.evaluate<number>(
      "document.documentElement.scrollWidth - document.documentElement.clientWidth",
    );
    expect(wider).toBe(0);
  });
});
