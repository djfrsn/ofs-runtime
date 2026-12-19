/**
 * Measure on the new page in a real browser: the fixture's scorers with their state, rates and
 * verdicts; the benchmark run as configurations by task, with the cell that did not run and the
 * judge's cost apart; the chart with its table; markup from a run file shown as text; and a run
 * reached and opened with the keyboard only. Ported from "measure" of `../ui.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MARKUP_SCRIPT } from "../../../src/ui/fixture/make-fixture-home.js";
import { watchedPage, type Setup } from "../helpers.js";
import { expectClean, mainText, open, setupApp } from "./support.js";
import { WAIT, focusOutline, tabUntil, taskId } from "./support-factory.js";

let s: Setup;

beforeAll(async () => {
  s = await setupApp();
}, 120_000);
afterAll(async () => {
  await s?.close();
});

async function scorers(): Promise<void> {
  const w = await watchedPage(s);
  try {
    // A scorer's own name: the view's opening words say "scorers" before any record has loaded.
    await open(s, w, "#/measure", "Docs quality");
    const text = await mainText(w);
    expect(text).toContain("Docs quality");
    expect(text).toContain("Clarity");
    // The validated scorer says what validated it; the other says what is missing.
    expect(text).toContain("agreement 100% on n=1 meets the thresholds");
    expect(text).toContain("no agreement record");
    expect(text).toContain("ofs score agreement");
    const quality = w.page.locator('[data-scorer$="/docs-quality"]');
    const clarity = w.page.locator('[data-scorer$="/clarity"]');
    // The scorer's own state, in its card's head, beside its name.
    const state = '[data-slot="card-header"] [data-slot="validation"]';
    expect(await quality.locator(state).innerText()).toBe("validated");
    expect(await clarity.locator(state).innerText()).toBe("unvalidated");
    // The pass rate with the verdicts behind it, and the verdicts themselves with their reasons.
    expect(await w.page.locator('[data-rate="docs-quality"]').innerText()).toBe(
      "100%",
    );
    expect(text).toContain("over 2 verdicts");
    expect(text).toContain("The change is correct and the check proves it.");
    expect(text).toContain("worker implementer");
    // Every score of a scorer that is not validated carries "unvalidated" beside it.
    const verdicts = clarity.locator('[data-slot="verdict"]');
    expect(await verdicts.count()).toBeGreaterThanOrEqual(2);
    expect(
      await verdicts.locator('[data-slot="validation"]').allInnerTexts(),
    ).toEqual(
      Array.from({ length: await verdicts.count() }, () => "unvalidated"),
    );
    // Each verdict links to the task behind it.
    expect(
      await clarity
        .getByRole("link", { name: taskId(s, "proof"), exact: true })
        .count(),
    ).toBe(1);
    expect(
      await clarity
        .getByRole("link", { name: taskId(s, "proof"), exact: true })
        .getAttribute("href"),
    ).toBe(`#/task/${taskId(s, "proof")}`);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function benchRun(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/measure", "Benchmarks");
    await w.page.locator('[data-bench="cells"]').waitFor();
    const text = await mainText(w);
    expect(text).toContain("Smoke");
    expect(text).toContain("worker implementer");
    for (const name of ["careful", "thrifty", "fast", "hello", "greeting"])
      expect(text).toContain(name);
    // The configuration table: the pass rates and the costs as the report sums them.
    const configurations = await w.page
      .locator('[data-bench="configurations"] tbody tr')
      .allInnerTexts();
    expect(configurations).toHaveLength(3);
    expect(configurations[0]).toContain("2/2 (100%)");
    expect(configurations[0]).toContain("$0.0391");
    expect(configurations[1]).toContain("1/2 (50%)");
    expect(configurations[2]).toContain("not reported");
    // Six cells, one per configuration and task; the refused one says it did not run, with why.
    expect(await w.page.locator('[data-bench="cells"] tbody td').count()).toBe(
      6,
    );
    const refused = w.page
      .locator('[data-bench="cells"] tbody tr')
      .nth(2)
      .locator("td")
      .nth(1);
    expect(await refused.innerText()).toContain("not run");
    expect(await refused.innerText()).toContain("model_not_found");
    // The judge's verdicts and its cost stand apart from the configurations'.
    const judge = await w.page.locator('[data-bench="judge"]').innerText();
    expect(judge).toContain("5 verdicts");
    expect(judge).toContain("$0.0210");
    expect(judge).toContain("5 judge turns that reported one");
    expect(judge).toMatch(/never counted in it/);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function chart(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/measure", "Cost against pass rate");
    // One point per configuration that reported a cost: the third is not drawn at zero.
    const drawn = w.page.getByRole("img", { name: /^Cost against pass rate/ });
    await drawn.waitFor();
    expect(await drawn.count()).toBe(1);
    expect(await drawn.evaluate((el) => el.tagName.toLowerCase())).toBe("svg");
    expect(await drawn.locator("[data-point]").count()).toBe(2);
    expect(await drawn.locator('[data-point="fast"]').count()).toBe(0);
    const omitted = await w.page.locator('[data-chart="omitted"]').innerText();
    expect(omitted).toContain("cost not reported");
    expect(omitted).toContain("fast");
    // The drawing is never the only way to read it.
    const table = await w.page.locator('[data-chart="table"]').innerText();
    expect(table).toContain("$0.0391");
    expect(table).toContain("$0.0135");
    expect(table).toContain("not reported");
    expect(table).toContain("100%");
    expect(table).toContain("50%");
    // Nothing in the drawing points anywhere.
    expect(await drawn.locator("[href], a, image").count()).toBe(0);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function markupAsText(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/measure", "Benchmarks");
    await w.page.locator('[data-bench="cells"]').waitFor();
    await expect.poll(() => mainText(w), WAIT).toContain(MARKUP_SCRIPT);
    expect(await w.page.locator("main script").count()).toBe(0);
    expect(await w.page.locator("main img").count()).toBe(0);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function runByKeyboard(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/", "Needs you");
    const nav = w.page.getByRole("navigation", { name: "Views" });
    await nav.getByRole("link", { name: "Measure" }).click();
    await w.page.getByRole("heading", { name: "Measure", level: 1 }).waitFor();
    expect(w.page.url()).toContain("#/measure");
    expect(
      await nav.locator('[aria-current="page"]').getAttribute("title"),
    ).toBe("Measure");
    const runs = w.page.getByRole("list", {
      name: "Benchmark runs, newest first",
    });
    await runs.waitFor();
    const found = await tabUntil(
      w.page,
      "a.tagName === 'A' && !!a.closest('[aria-label=\"Benchmark runs, newest first\"]')",
      80,
    );
    expect(found, "a run of the list is reachable with Tab").toBe(true);
    expect(await focusOutline(w.page)).not.toBe("none");
    await w.page.keyboard.press("Enter");
    await expect.poll(() => w.page.url(), WAIT).toContain("#/measure?run=b-");
    await w.page.locator('[data-bench="cells"]').waitFor();
    // The run on show is marked in the list, in its markup and in words.
    const shown = runs.getByRole("link").and(w.page.locator("[aria-current]"));
    await expect.poll(() => shown.count(), WAIT).toBe(1);
    const id = (await shown.textContent()) ?? "";
    expect(w.page.url()).toContain(`run=${id}`);
    const row = runs
      .getByRole("listitem")
      .filter({ has: w.page.locator('a[aria-current="true"]') });
    expect((await row.textContent()) ?? "").toContain("shown below");
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

describe("measure", () => {
  it(
    "shows the fixture’s scorers: the validated one, the unvalidated one, their rates and their verdicts",
    scorers,
  );
  it(
    "shows the run as configurations by task, with a cell that did not run and a cost nobody reported",
    benchRun,
  );
  it(
    "draws the chart as SVG, leaves an unreported cost out of it, and says the same in a table",
    chart,
  );
  it(
    "a value from a run file that holds markup is shown as text, and nothing runs or loads",
    markupAsText,
  );
  it(
    "a run is reached and opened with the keyboard only, and the navigation marks the view",
    runByKeyboard,
  );
});
