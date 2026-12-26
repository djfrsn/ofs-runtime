/**
 * A benchmark run from its page, in a real browser on the real server over a scratch home: a person
 * queues it from the form, follows it while a runner with a scripted agent (no model) runs trials,
 * opens one that ended, and cancels the run. What was written is read from the run's log. With
 * `act.test.ts` and `improvement-act.test.ts`, one of the few browser tests whose page sends anything but
 * a GET.
 */
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  BENCH_CANCEL_PATH,
  BENCH_START_PATH,
} from "../../../src/app/act-bench.js";
import { PERSON, room } from "../../app/act-helpers.js";
import { benchHome } from "../../runtime/bench-kit.js";
import { useTemp } from "../../runtime/helpers.js";
import { SHOTS, withExperimental } from "../helpers.js";

/** The page as built (`npm run test:browser` builds first). */
const PAGE = join(import.meta.dirname, "../../../dist/app/page");
const temp = useTemp("file");

let browser: Browser;
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(() => browser?.close());

const main = (page: Page) => page.locator("main").innerText();
/** Until the page says it, without a reload. */
const says = (page: Page, words: RegExp) =>
  expect.poll(() => main(page), { timeout: 20_000 }).toMatch(words);

it("AC1, AC4, AC5, AC6: a person queues a run, follows it, opens a trial and cancels the run", async () => {
  const bench = await benchHome(temp, { places: 2 });
  const r = await room(bench.home, PERSON, { webRoot: PAGE });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1200 },
  });
  try {
    const page = await context.newPage();
    await withExperimental(page);
    const sent: string[] = [];
    const loads: string[] = [];
    const errors: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET")
        sent.push(new URL(request.url()).pathname);
      if (request.isNavigationRequest()) loads.push(request.url());
    });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${r.origin}/${bench.entry.id}/benchmarks/core/new`);
    await page.getByRole("textbox", { name: "Run name" }).fill("two sizes");
    await says(page, /20 of 20 chosen/);
    await page.getByRole("button", { name: "Queue benchmark run" }).click();
    await page.getByRole("heading", { level: 1, name: "two sizes" }).waitFor();
    const runId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
    const { plan, trials } = bench.state(runId);
    expect(plan).toMatchObject({ name: "two sizes", trials: 3 });
    expect(plan.tasks).toHaveLength(20);
    await says(page, new RegExp(`Finished\\s+0 of ${trials.length}`));

    const runner = bench.start();
    await says(page, /Running now\s+2/);
    bench.turns[0]?.end();
    await says(page, new RegExp(`Finished\\s+1 of ${trials.length}`));
    await says(page, /Cost so far\s+≥ \$0\.50/);

    await page.getByRole("link", { name: /^(Passed|Failed), / }).click();
    await page.getByRole("heading", { name: "Conversation" }).waitFor();
    await says(page, /Checks[\s\S]*Change[\s\S]*Turn 1/);
    await page.setViewportSize({ width: 390, height: 900 });
    expect(
      await page.evaluate<number>(
        "document.documentElement.scrollWidth - document.documentElement.clientWidth",
      ),
    ).toBe(0);
    await page.screenshot({
      path: join(SHOTS, "next-act-bench-trial-390.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1200 });
    await page.getByRole("link", { name: `Run ${runId}` }).click();

    await page.getByRole("button", { name: "Cancel run" }).click();
    const dialog = page.getByRole("dialog", { name: "Cancel this run?" });
    expect(bench.state(runId).status).toBe("running");
    await dialog.getByRole("button", { name: "Cancel run" }).click();
    await says(page, /Cancelled by sam/);
    bench.endAll();
    await says(page, /marked incomplete\. \d+ trials did not run\./);
    await page.screenshot({
      path: join(SHOTS, "next-act-bench-cancelled.png"),
      fullPage: true,
    });
    const over = bench.state(runId);
    expect(over.status).toBe("cancelled");
    const ended = over.trials.filter(({ state }) => state === "ended").length;
    expect(await main(page)).toContain(
      `${trials.length - ended} trials did not run.`,
    );
    expect(sent).toEqual([BENCH_START_PATH, BENCH_CANCEL_PATH]);
    expect(loads).toHaveLength(1);
    expect(errors).toEqual([]);
    await runner.stop();
  } finally {
    await context.close();
  }
});
