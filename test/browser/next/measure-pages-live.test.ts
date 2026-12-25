/**
 * The Benchmarks and the Scorers pages over the fixture home: the way from a list to one of its
 * things and back, and numbers that change while the page is open, which move nothing. Every test
 * ends by checking that the policy was not violated and that every request was a GET
 * (`shell-support.ts`).
 */
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type {
  MeasureResponse,
  ScorerRowView,
} from "../../../src/ui/server/api-types.js";
import { appendError, taskId } from "./fixture.js";
import { SHOTS } from "../helpers.js";
import { axeFinds, boxes, mainText } from "./measure-support.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on, served, factory } = servedShell();

/** What of an answer about the benchmarks a test changes here; the rest passes as it came. */
const Answer = z.looseObject({
  runs: z.array(z.looseObject({ costUsd: z.number().nullish() })),
  run: z
    .looseObject({
      configurations: z.array(
        z.looseObject({ costUsd: z.number().nullable() }),
      ),
    })
    .optional(),
});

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
      tasks: verdicts,
    };
  });
  const verdicts = weekly.reduce((sum, week) => sum + week.verdicts, 0);
  const passed = weekly.reduce((sum, week) => sum + week.passed, 0);
  return {
    factory: { id, name: "storefront" },
    slug,
    name: slug,
    validated: true,
    minSamples: 20,
    minAgreement: 0.8,
    labelled: 20,
    graded: verdicts,
    cost: {
      judgeCalls: verdicts,
      usd: verdicts * 0.04,
      estimatedUsd: null,
      notReported: 0,
      average: { usd: 0.04, estimated: false },
    },
    rubricUnclear: false,
    grades: {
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
    },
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

/**
 * The benchmarks of the docs factory as if they were the storefront's, whose tasks a test can
 * add an event to: every cost is a hundred times as high once `now` was called, and the page
 * reads again because a task of its factory changed.
 */
async function onDearer(
  body: (page: Page, now: () => void) => Promise<void>,
): Promise<void> {
  let times = 1;
  const shop = factory("storefront");
  const docs = factory("docs-site");
  await on(
    `/${shop}/benchmarks`,
    async (page) => {
      await page.getByRole("table", { name: "Benchmark runs" }).waitFor();
      await settled(page);
      await body(page, () => {
        times = 100;
        appendError(served(), taskId(served(), "waiting"), "something new");
      });
    },
    {
      before: async (page) => {
        await page.route("**/api/measure?*", async (route) => {
          const url = route.request().url().replace(shop, docs);
          const response = await route.fetch({ url });
          const text = (await response.text()).replaceAll(docs, shop);
          const json = Answer.parse(JSON.parse(text));
          for (const row of json.runs)
            if (row.costUsd !== undefined && row.costUsd !== null)
              row.costUsd *= times;
          for (const one of json.run?.configurations ?? [])
            if (one.costUsd !== null) one.costUsd *= times;
          await route.fulfill({ response, json });
        });
      },
    },
  );
}

const costOf = (text: string) => /≥ \$([\d,.]+)/.exec(text)?.[1] ?? "";

describe("over the fixture home", () => {
  it("numbers that change over the live stream move no card of the list of scorers", async () => {
    await onChanging("", async (page, now) => {
      const was = await boxes(page);
      // Four numbers, the chart, three cards and the group they are in, at the least.
      expect(was.length).toBeGreaterThan(9);
      const text = await mainText(page);
      expect(text).toMatch(/Overall pass rate[\s\S]{0,40}60%/);
      now();
      await expect
        .poll(() => mainText(page))
        .toMatch(/Overall pass rate[\s\S]{0,40}90%/);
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
      const opens = page
        .getByRole("button", { name: /^Open (?!trials)/ })
        .first();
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

describe("costs that change over the live stream", () => {
  it("costs that change move no row of the list of runs", async () => {
    await onDearer(async (page, now) => {
      const was = await boxes(page);
      expect(was.length).toBeGreaterThan(4);
      const cost = costOf(await mainText(page));
      expect(cost).not.toBe("");
      now();
      await expect
        .poll(async () => costOf(await mainText(page)))
        .not.toBe(cost);
      expect(await boxes(page)).toEqual(was);
    });
  });

  it("nor any card of what a run found", async () => {
    await onDearer(async (page, now) => {
      await page
        .getByRole("table", { name: "Benchmark runs" })
        .getByRole("link")
        .first()
        .click();
      await page.getByRole("table", { name: "Configurations" }).waitFor();
      await settled(page);
      const was = await boxes(page);
      expect(was.length).toBeGreaterThan(12);
      const cost = costOf(await mainText(page));
      expect(cost).not.toBe("");
      now();
      await expect
        .poll(async () => costOf(await mainText(page)))
        .not.toBe(cost);
      await settled(page);
      expect(await boxes(page)).toEqual(was);
    });
  });
});

describe("planning a benchmark run", () => {
  it("from the suite's Run to the form: the fixture's own tasks and configurations, an estimate from the run it has, the command, and nothing sent", async () => {
    const docs = factory("docs-site");
    await on(`/${docs}/benchmarks/smoke`, async (page) => {
      await page.getByRole("link", { name: "Run", exact: true }).click();
      await page.getByRole("heading", { name: "New benchmark run" }).waitFor();
      await page.getByRole("heading", { name: "Estimate" }).waitFor();
      await settled(page);
      const words = await mainText(page);
      expect(words).toMatch(/\d+ of \d+ selected · pinned to commits/);
      expect(words).toContain(`ofs bench smoke --factory ${docs}`);
      // What the estimate's read gave is what the card says: never a figure of its own.
      expect(words).toMatch(
        /Cost\s+(No estimate|≥ \$\d+\.\d\d local estimate)/,
      );
      expect(await axeFinds(page)).toEqual([]);
      await page
        .getByRole("button", { name: "One more: Trials per task" })
        .click();
      expect(await mainText(page)).toContain("--trials 2");
      const queue = page.getByRole("button", { name: /Queue benchmark run/ });
      expect(await queue.getAttribute("aria-disabled")).toBe("true");
      await queue.click({ force: true });
      await page.screenshot({
        path: join(SHOTS, "next-benchmarks-new-run.png"),
        fullPage: true,
      });
      await page.getByRole("link", { name: "Cancel" }).click();
      await page.getByRole("table", { name: "Benchmark runs" }).waitFor();
    });
  });
});
