/**
 * The Spend and the Efficiency tabs of Metrics in a real browser, over a home with real-shaped
 * records: every figure the page draws is checked against a sum written out by hand. The states and
 * the sizes of the tabs are in `metrics-spend.test.ts`; the route's own numbers in
 * `test/ui/spend.test.ts`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { beforeAll, describe, expect, it } from "vitest";
import { writeSpendHome } from "../../ui/spend-home.js";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on, served } = servedShell();

/** What a number's card says, line by line, without the name of its icon. */
const said = async (page: Page, name: string) =>
  (await page.getByRole("group", { name, exact: true }).innerText())
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("About "));

/** What each of `rows` says, as one line. */
const linesOf = async (rows: Locator) =>
  (await rows.allInnerTexts()).map((row) => row.replace(/\s+/g, " ").trim());

/** The rows of a list of bars, each as one line. */
const rowsOf = (page: Page, label: string) =>
  linesOf(page.getByRole("list", { name: label }).getByRole("listitem"));

/** Each pull request a table names, with its state, as a reader that hears the page is told. */
const pullsOf = (table: Locator): Promise<string[]> =>
  table
    .getByRole("link", { name: /^Pull request / })
    .evaluateAll((links) =>
      links.map((link) =>
        (link.getAttribute("aria-label") ?? "").replace(
          /^Pull request | \(opens in a new tab\)$/g,
          "",
        ),
      ),
    );

/**
 * The page over real-shaped records (`test/ui/spend-home.ts`): two merged tasks, one of them
 * started by an automation and with a turn that reported no cost, a completed one whose pull
 * request nobody merged and one of whose turns was estimated, a failed one, a running one, and a
 * scorer's turn. Every figure drawn is written out here from the costs in that file.
 */
describe("over a home with real-shaped records", () => {
  let ledger = "";
  beforeAll(async () => {
    ({ factory: ledger } = await writeSpendHome(served()));
  }, 120_000);

  it("Efficiency, all time: every number, bar and row is the sum of the records behind it", async () => {
    await on(`/${ledger}/metrics?tab=efficiency&range=all`, async (page) => {
      await page.setViewportSize({ width: 1440, height: 1600 });
      await page
        .getByRole("group", { name: "Cost per completed task", exact: true })
        .waitFor();
      await page.getByRole("table", { name: "Most expensive tasks" }).waitFor();
      // Merged: 2.45 + 3.00 = 5.45 for two, 2.725 each; one of their turns reported no cost.
      expect(await said(page, "Cost per merged PR")).toEqual([
        "Cost per merged PR",
        "≥ $2.73",
        "1 turn reported no cost",
      ]);
      // 1,000 / 2.725 = 366.97.
      expect(await said(page, "PRs merged per $1K")).toEqual([
        "PRs merged per $1K",
        "≤ 367",
        "2 merged PRs in the range",
      ]);
      // 600 + 300 + 120 + 900 seconds of turns for two merges: 16 minutes each.
      expect(await said(page, "Agent hours / merged PR")).toEqual([
        "Agent hours / merged PR",
        "16m",
        "Agent turn time behind each merge",
      ]);
      // The same four turns; the other six have no time. Days: 25 February, 3, 4, 5 and 6 March.
      expect((await said(page, "Agent hours")).join(" | ")).toBe(
        "Agent hours | ≥ 32m | over 5 days · 3 tasks completed | 6 turns recorded no time",
      );
      // Completed: 2.45 + 3.00 + 0.10 = 5.55 for three; an estimate and a missing cost beside it.
      expect(await said(page, "Cost per completed task")).toEqual([
        "Cost per completed task",
        "≥ $1.85",
        "3 completed tasks",
      ]);
      // The weeks: 3.00 for the one merge of the first, 2.45 for the one of the second.
      const weeks = page.getByRole("table", {
        name: "Cost per merged PR by week: the numbers",
      });
      expect(await linesOf(weeks.getByRole("row"))).toEqual([
        "Week of Cost per merged PR Merged PRs",
        "Feb 23 ≥ $3.00 1",
        "Mar 2 $2.45 1",
      ]);
      expect(await rowsOf(page, "Cost per merged PR by automation")).toEqual([
        "nightly ≥ $3.00",
        "Manual tasks $2.45",
      ]);
      // The implementer 1.25 + 0.75 + 3.00 over two merges; the reviewer 0.40; the scorer 0.05.
      expect(await rowsOf(page, "Cost per merged PR by worker")).toEqual([
        "implementer · 4 tasks $2.50",
        "reviewer · 2 tasks ≥ $0.20",
        "scorer · 1 task $0.03",
      ]);
      const table = page.getByRole("table", { name: "Most expensive tasks" });
      expect((await linesOf(table.getByRole("row"))).slice(1)).toEqual([
        "#8 Bump the tax tables claude-opus-5-5 +1 2.5K in · 250 out ≥ $3.00",
        "#7 X-gift Add a gift message field to checkout claude-opus-5-5 +2 2.1K in · 205 out $2.45",
        "No pull request Migrate the order table claude-opus-5-5 1.5K in · 150 out $2.00",
        "#9 Round totals to the cent claude-haiku-5-5 +1 400 in · 40 out ≥ $0.10",
      ]);
      // Two merged, and the one with no merge recorded is not said to be.
      expect(await pullsOf(table)).toEqual([
        "8, Merged",
        "7, Merged",
        "9, Open",
      ]);
      mkdirSync(SHOTS, { recursive: true });
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, "next-metrics-efficiency-real-shaped.png"),
      });
    });
  });

  it("Spend, all time and the last 7 days: every number and row is the sum of the turns behind it", async () => {
    await on(`/${ledger}/metrics?tab=spend&range=all`, async (page) => {
      await page.setViewportSize({ width: 1440, height: 1200 });
      await page
        .getByRole("group", { name: "Reported spend", exact: true })
        .waitFor();
      await page.getByRole("list", { name: "Spend by model" }).waitFor();
      // 2.45 + 3.00 + 0.10 + 2.00 + 0.50; the estimate of 0.20 beside it, never in it.
      expect(await said(page, "Reported spend")).toEqual([
        "Reported spend",
        "≥ $8.05",
        "plus ~$0.20 estimated over 1 turn · 1 turn reported no cost",
      ]);
      // From 25 February to 8 March: 8.05 / 12 = 0.67.
      expect(await said(page, "Daily average")).toEqual([
        "Daily average",
        "≥ $0.67",
        "Over 12 days",
      ]);
      expect(await said(page, "Scorer spend")).toEqual([
        "Scorer spend",
        "$0.05",
        "Judges scoring 1 task",
      ]);
      expect(await rowsOf(page, "Spend by model")).toEqual([
        "claude-opus-5-5 $7.50",
        "claude-sonnet-5-5 ≥ $0.40",
        "claude-haiku-5-5 $0.15",
        "gpt-5.6-luna 1 turn reported no cost",
      ]);
      await expect
        .poll(() => page.locator("main .ofs-amount-foot").innerText())
        .toMatch(/Rework\s+sent back 1×\s+\$0\.75/);
      const weeks = page.getByRole("table", {
        name: "Reported spend by week: the numbers",
      });
      expect(
        (await weeks.getByRole("row").allInnerTexts())
          .slice(1)
          .map((row) => row.replace(/\s+/g, " ").trim()),
      ).toEqual(["Feb 23 ≥ $3.00", "Mar 2 ≥ $5.05"]);
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, "next-metrics-spend-real-shaped.png"),
      });
      // The last 7 days: 5.05 of this week against 3.00 of the 7 days before, 68% more.
      await page.getByRole("button", { name: "All time" }).click();
      await page.getByRole("menuitemradio", { name: "Last 7 days" }).click();
      await expect
        .poll(() => said(page, "Reported spend"))
        .toEqual([
          "Reported spend",
          "≥ $5.05",
          "↑",
          "up",
          "68% vs previous 7 days",
          "plus ~$0.20 estimated over 1 turn",
        ]);
      expect(await said(page, "Daily average")).toEqual([
        "Daily average",
        "≥ $0.72",
        "Over 7 days",
      ]);
    });
  });
});
