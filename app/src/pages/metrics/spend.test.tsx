/**
 * What the Spend and the Efficiency tabs of Metrics say, in the frame over their made-up server;
 * their look: `test/browser/next/`. The sums themselves are checked where they are made:
 * `test/ui/spend.test.ts` and `test/numbers/spend.test.ts`.
 */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SPEND_DEFINITIONS } from "../../../../src/numbers/spend.ts";
import type { SpendResponse } from "../../../../src/ui/server/api/spend-types.ts";
import { boundedText } from "../../data/cost.ts";
import { hoursText, moneyOf } from "../../kit/format.ts";
import { switchExperimental } from "../../shell/experimental.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { BENCH } from "./metrics.bench.ts";
import { workedText } from "./spend-parts.tsx";
import {
  agentTimeText,
  amountText,
  caveatOf,
  footnote,
  namesVersion,
  tickText,
  timeCaveatOf,
  usageText,
  weekName,
} from "./spend-words.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`metrics/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./metrics.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main").textContent;
const kpi = (name: string) => screen.getByRole("group", { name });
const card = (name: string) => screen.getByRole("region", { name });

const STATES = [
  [
    "spend",
    "Reported spendAbout Reported spend≥ $505↓ down 11% vs previous 90 days",
  ],
  ["spend-all-time", "Reported spendAbout Reported spend≥ $505plus ~$19.24"],
  ["spend-whole", "Reported spendAbout Reported spend$505↓ down 11%"],
  ["spend-alias", "version not recorded"],
  ["spend-nothing", "Reported spendAbout Reported spendNot recorded"],
  ["spend-long-names", "≥ $1,234,568"],
  ["spend-loading", "Reported spendLoading"],
  [
    "efficiency",
    "Cost per merged PRAbout Cost per merged PR≥ $5.00↓ down 11% vs previous 90 days",
  ],
  ["efficiency-one-worker", "Worker·Reviewer"],
  [
    "efficiency-no-merge",
    "Cost per merged PRAbout Cost per merged PRNot recordedNo merge recorded",
  ],
  ["efficiency-nothing", "No task that finished in this range has a cost."],
  [
    "efficiency-long-names",
    "implementation-checkpoint-implementation-checkpoint-",
  ],
  [
    "efficiency-unreadable",
    "its state was written by a newer version of the runtime",
  ],
  ["efficiency-unavailable", "The control room's server does not answer"],
] as const;

test.each(STATES)(
  "the state %s says %j, and React reports nothing",
  async (state, words) => {
    const reported = vi.spyOn(console, "error").mockReturnValue();
    await open(state);
    await pass(3000);
    expect(main()).toContain(words);
    expect(reported.mock.calls).toEqual([]);
    reported.mockRestore();
  },
);

test("no state of the two tabs is missing from the test above", () => {
  expect(STATES.map(([state]) => state)).toEqual(
    [...BENCH.keys()].filter((state) => /^(?:spend|efficiency)/.test(state)),
  );
});

const groups = () =>
  screen.getAllByRole("group").flatMap((one) => {
    const name = one.getAttribute("aria-label");
    return one.classList.contains("ofs-kpi") && name !== null ? [name] : [];
  });

const headings = () =>
  within(screen.getByRole("main"))
    .getAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);

test("Efficiency: the cards are the board's, in its order, with the cost of a completed task after them", async () => {
  await open("efficiency");
  expect(groups()).toEqual([
    "Cost per merged PR",
    "PRs merged per $1K",
    "Agent hours / merged PR",
    "Agent hours",
    "Cost per completed task",
  ]);
  expect(headings()).toEqual([
    "Cost per merged PR",
    "Cost per merged PR by automation",
    "Cost per merged PR by worker",
    "Most expensive tasks",
  ]);
  expect(screen.getByRole("tab", { selected: true }).textContent).toBe(
    "Efficiency",
  );
});

test("Spend: the cards are the board's, in its order", async () => {
  await open("spend");
  expect(groups()).toEqual(["Reported spend", "Daily average", "Scorer spend"]);
  expect(headings()).toEqual(["Spend by week", "Spend by model"]);
});

test("a lower bound says so before the number and on a chip; the other way for a number that falls as the cost rises", async () => {
  await open("efficiency");
  expect(kpi("Cost per merged PR").textContent).toContain("≥ $5.00");
  expect(kpi("Cost per merged PR").textContent).toContain(
    "plus ~$3.12 estimated over 104 turns · 6 turns reported no cost",
  );
  expect(kpi("PRs merged per $1K").textContent).toContain("≤ 200");
  cleanup();
  await open("spend-whole");
  expect(kpi("Reported spend").textContent).not.toContain("≥");
  expect(kpi("Reported spend").textContent).not.toContain("estimated");
});

test("Agent hours: the time of the range, over its days and completed tasks, with what it leaves out", async () => {
  await open("efficiency");
  // 806 turns of the thirteen weeks, 12 of them without a time: 794 of 9 minutes each.
  expect(kpi("Agent hours").textContent).toBe(
    "Agent hoursAbout Agent hours≥ 119.1hover 65 days · 128 tasks completed12 turns recorded no time",
  );
  // The runtime's own words, in the documents and the answer, say which turns are counted, and whose time it is.
  expect(SPEND_DEFINITIONS.agentTime).toMatch(
    /every agent turn that returned in the range.*tasks that finished and of tasks that did not, judge turns included.*not an estimate of how long a person/,
  );
});

test("Agent hours: a range without a turn has none, and a merge is not needed for them", async () => {
  await open("efficiency-nothing");
  expect(kpi("Agent hours").textContent).toBe(
    "Agent hoursAbout Agent hoursNot recordedNo turn in this range",
  );
  cleanup();
  await open("efficiency-no-merge");
  expect(kpi("Agent hours").textContent).toContain("≥ 119.1h");
});

test("agent hours as they are written", () => {
  expect(workedText(3, 66)).toBe("over 3 days · 66 tasks completed");
  expect(workedText(1, 1)).toBe("over 1 day · 1 task completed");
  expect(workedText(0, 0)).toBe("No turn in this range");
  expect(workedText(0, 2)).toBe("No turn in this range · 2 tasks completed");
  const time = { ms: 5_040_000, notRecorded: 0, days: 1 };
  expect(agentTimeText(time)).toBe("1.4h");
  expect(timeCaveatOf(time)).toBeUndefined();
  expect(agentTimeText({ ...time, notRecorded: 1 })).toBe("≥ 1.4h");
  expect(timeCaveatOf({ ...time, notRecorded: 1 })?.text).toBe(
    "1 turn recorded no time",
  );
  // No turn of the range recorded a time: there is no number, and not a zero.
  expect(agentTimeText({ ms: null, notRecorded: 3, days: 1 })).toBeNull();
});

test("a task of the table leads to its page, and its pull request to the forge", async () => {
  await open("efficiency");
  const table = within(card("Most expensive tasks"));
  expect(
    table
      .getByRole("link", { name: /^Keep the cart when a session expires/ })
      .getAttribute("href"),
  ).toBe("/storefront-00000001/tasks/t-001");
  const forge = table.getByRole("link", { name: /^Pull request 418, / });
  expect(forge.getAttribute("href")).toBe(
    "https://github.com/example-org/storefront/pull/418",
  );
  expect(forge.getAttribute("rel")).toContain("noreferrer");
  // One that nobody merged is not said to be merged, and a task without one says that.
  expect(
    table.queryByRole("link", { name: /^Pull request 433, Open/ }),
  ).not.toBeNull();
  expect(card("Most expensive tasks").textContent).toContain("No pull request");
});

test("nothing splits a cost into parts nobody records; a tab that is not built is off", async () => {
  await open("efficiency");
  const table = card("Most expensive tasks");
  expect(table.textContent).not.toMatch(/Tools|Compute/);
  expect(table.querySelectorAll("[aria-disabled]")).toHaveLength(0);
  expect(
    screen.getByRole("tab", { name: /Autonomy/ }).getAttribute("aria-disabled"),
  ).toBe("true");
});

test("no merge recorded: no cost is made up for one, and the cost of a completed task stands", async () => {
  await open("efficiency-no-merge");
  for (const name of [
    "Cost per merged PR",
    "PRs merged per $1K",
    "Agent hours / merged PR",
  ])
    expect(kpi(name).textContent).toContain("Not recorded");
  expect(kpi("Cost per completed task").textContent).toContain("≥ $4.21");
  expect(card("Cost per merged PR by automation").textContent).toContain(
    "No merge is recorded in this range.",
  );
});

test("Spend by model: an estimate is marked and not added, and turns with no cost are counted", async () => {
  await open("spend");
  const text = card("Spend by model").textContent;
  expect(text).toContain("Opus 5.5$360");
  expect(text).toContain("GPT-6.2 Sol~$19.24");
  expect(text).toContain("GPT-5.6 Luna34 turns reported no cost");
  // Its id is there on hover (AC1).
  expect(
    within(card("Spend by model")).getByTitle("claude-opus-5-5").textContent,
  ).toBe("Opus 5.5");
  expect(text).toContain("Reworksent back 61×≥ $95.93");
  expect(kpi("Scorer spend").textContent).toContain("Judges scoring 85 tasks");
});

test("Spend by model: a row under an alias says that its version is not recorded, and no other row does", async () => {
  await open("spend-alias");
  const rows = within(card("Spend by model"))
    .getAllByRole("listitem")
    .map((row) => row.textContent);
  expect(rows.filter((row) => row.includes("version not recorded"))).toEqual([
    "opus · 3 turns reported no costversion not recorded≥ $212",
    "sonnetversion not recorded2 turns reported no cost",
  ]);
  expect(rows.length).toBeGreaterThan(2);
  expect(namesVersion("claude-opus-5")).toBe(true);
  // The size of the context, which some names carry in brackets, is no version.
  expect(namesVersion("opus[1m]")).toBe(false);
});

/** What each number of the tab says of itself, by its label. */
async function saidOf() {
  const said: Record<string, string | null> = {};
  for (const name of groups()) {
    within(kpi(name))
      .getByRole("button", { name: `About ${name}` })
      .focus();
    await pass();
    said[name] = screen.getByRole("tooltip").textContent;
  }
  return said;
}

const HIGHER = "Some turns reported no cost, so the real cost may be higher.";
const SPEND =
  "Reported cost of all agent work in this range, including unfinished tasks.";
const DAILY = "Spend divided by the days in this range, including today.";
const SCORERS = "The part of the spend used by scorers.";
const EACH_MERGED = "Average agent cost of each PR merged in this range.";
const PER_THOUSAND =
  "How many merged PRs $1,000 pays for at the current cost per PR.";

test("Spend: a number says what it is in a sentence, and one more where it has a ≥", async () => {
  await open("spend");
  expect(await saidOf()).toEqual({
    "Reported spend": `${SPEND} ${HIGHER}`,
    "Daily average": `${DAILY} ${HIGHER}`,
    "Scorer spend": `${SCORERS} ${HIGHER}`,
  });
  cleanup();
  await open("spend-whole");
  expect(await saidOf()).toEqual({
    "Reported spend": SPEND,
    "Daily average": DAILY,
    "Scorer spend": SCORERS,
  });
});

test("Efficiency: a number says what it is, and which way it may be wrong where some cost is missing", async () => {
  const rest = {
    "Agent hours / merged PR":
      "Average agent working time behind each merged PR.",
    "Agent hours":
      "Total agent working time in this range. Agents working at the same time each count in full.",
  };
  const completed = "Average agent cost of each task completed in this range.";
  await open("efficiency");
  expect(await saidOf()).toEqual({
    ...rest,
    "Cost per merged PR": `${EACH_MERGED} ${HIGHER}`,
    "PRs merged per $1K": `${PER_THOUSAND} Some turns reported no cost, so the real number may be lower.`,
    "Cost per completed task": `${completed} ${HIGHER}`,
  });
  cleanup();
  // No number of a merge is shown, so nothing is said of how far it is off.
  await open("efficiency-no-merge");
  expect(await saidOf()).toMatchObject({
    "Cost per merged PR": EACH_MERGED,
    "PRs merged per $1K": PER_THOUSAND,
  });
});

test("money as it is written", () => {
  expect(moneyOf(4.857)).toBe("$4.86");
  expect(moneyOf(99.994)).toBe("$99.99");
  expect(moneyOf(505.3)).toBe("$505");
  expect(moneyOf(3024.17)).toBe("$3,024");
  const cost = {
    usd: 2,
    reported: 3,
    estimatedUsd: null,
    estimated: 0,
    notReported: 0,
    inputTokens: 1_250_000,
    outputTokens: null,
  };
  expect(amountText(cost)).toBe("$2.00");
  expect(boundedText("7", cost, "≤")).toBe("7");
  expect(caveatOf(cost)).toBeUndefined();
  expect(footnote(cost)).toContain("What your providers bill can differ.");
  expect(usageText(cost)).toBe("1.25m in · – out");
  const partly = { ...cost, estimatedUsd: 0.5, estimated: 1, notReported: 2 };
  expect(amountText(partly)).toBe("≥ $2.00");
  expect(boundedText("7", partly, "≤")).toBe("≤ 7");
  expect(caveatOf(partly)?.text).toBe(
    "plus ~$0.50 estimated over 1 turn · 2 turns reported no cost",
  );
  const estimated = { ...partly, usd: null, reported: 0, notReported: 0 };
  expect(amountText(estimated)).toBe("~$0.50");
  expect(
    amountText({
      ...estimated,
      estimatedUsd: null,
      estimated: 0,
      notReported: 1,
    }),
  ).toBe("not reported");
  expect(usageText({ ...cost, inputTokens: null })).toBeUndefined();
  expect(hoursText(20_000)).toBe("1m");
  expect(hoursText(691_319)).toBe("12m");
  expect(hoursText(5_040_000)).toBe("1.4h");
  expect(hoursText(4_140_000)).toBe("1.2h");
  expect(weekName("2026-03-02")).toBe("Mar 2");
  expect(weekName("2026-11-16")).toBe("Nov 16");
  expect(weekName("not a day")).toBe("not a day");
  expect(tickText(0.5)).toBe("$0.50");
  expect(tickText(8)).toBe("$8");
  expect(tickText(2000)).toBe("$2K");
});

test("the spend of scorers has its number where it is part of the sums, and else only while scorers are shown", async () => {
  await open("spend");
  expect(kpi("Scorer spend")).toBeDefined();
  expect(card("Spend by model").textContent).toContain(
    "Stages and scorers together",
  );
  cleanup();
  const { services } = await open("spend-nothing");
  expect(screen.queryByRole("group", { name: "Scorer spend" })).toBeNull();
  expect(main()).not.toMatch(/scorer/i);
  act(() => switchExperimental(services.openStorage, true));
  expect(kpi("Scorer spend").textContent).toContain("No scorer judged a task");
});

const isSpend = (answer: unknown): answer is SpendResponse =>
  answer instanceof Object && "byAutomation" in answer;

/** What the server of a state answers for the spend of the last 90 days. */
function answered(state: string): SpendResponse {
  const found = [...(BENCH.get(state)?.answers ?? [])].find(
    ([path]) => path.startsWith("/api/spend") && path.includes("range=90d"),
  );
  const answer = found?.[1];
  if (!isSpend(answer)) throw new Error(`no spend in ${state}`);
  return answer;
}

const listed = (name: string) =>
  within(screen.getByRole("list", { name }))
    .getAllByRole("listitem")
    .map((row) => row.textContent);

test("Efficiency: what a merge cost is listed by automation, by worker and by week, as the server sent it", async () => {
  await open("efficiency");
  const { byAutomation, byWorker, weeks } = answered("efficiency");
  const byAutomations = listed("Cost per merged PR by automation");
  expect(byAutomations).toHaveLength(byAutomation.length);
  for (const [index, { automation, merged }] of byAutomation.entries()) {
    expect(byAutomations[index]).toContain(automation ?? "Manual tasks");
    if (merged.each !== null)
      expect(byAutomations[index]).toContain(moneyOf(merged.each));
  }
  expect(byAutomation.some(({ merged }) => merged.each !== null)).toBe(true);
  expect(listed("Cost per merged PR by worker")).toEqual(
    byWorker.map(({ tasks }) =>
      expect.stringContaining(`${tasks.length} tasks`),
    ),
  );
  const table = screen.getByRole("table", {
    name: "Cost per merged PR by week: the numbers",
  });
  // A row for each week, under the names of the columns.
  expect(within(table).getAllByRole("row")).toHaveLength(weeks.length + 1);
});
