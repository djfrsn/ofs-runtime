/** What the page of a run says of its verdict, in the frame over its made-up server. */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { SHOP } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function open(state: string) {
  const server = seededServer(`benchmarks/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./benchmarks.tsx"));
  await act(() => vi.advanceTimersByTimeAsync(1000));
}

const main = () => screen.getByRole("main");
const group = (name: string) =>
  within(main()).getByRole("group", { name }).textContent;
const rowsOf = (name: RegExp) =>
  within(within(main()).getByRole("table", { name }))
    .getAllByRole("row")
    .map((row) => row.textContent);

test("AC1, AC3: a clear winner is named with its Overall and the range of its lead; it is the most efficient, and each cheaper one says what it gives up", async () => {
  await open("verdict-winner");
  const best = group("Highest quality");
  expect(best).toContain("high-quality0.91 Overall");
  expect(best).toContain(
    "Its lead over balanced is likely between 14 and 35 points of Overall.",
  );
  const efficient = group("Most efficient");
  expect(efficient).toContain("high-quality0.91 · $4.10");
  expect(efficient).toContain("balanced: 24 points lower, for 46% of the cost");
  expect(group("Lowest cost option")).toContain("balanced0.67 · $1.90");
  expect(screen.queryByRole("img", { name: /likely range of/ })).toBeNull();
});

test("AC2, AC4: with no clear winner none is named best, the line shows how far it may go either way, and the cheapest not shown to be worse is the most efficient", async () => {
  await open("verdict-no-winner");
  const best = group("Highest quality");
  expect(best).toContain("No clear winner");
  expect(best).toContain(
    "high-quality could still be up to 28 points better, or balanced up to 15 points.",
  );
  expect(best).not.toContain("Overall");
  const line = within(main()).getByRole("img", {
    name: "The likely range of the difference: from balanced better by 15 to high-quality better by 28",
  });
  expect(line.textContent).toBe("balanced betterSamehigh-quality better");
  expect(group("Most efficient")).toContain(
    "balanced0.77 · $1.90The cheapest of those the run cannot tell apart: high-quality and balanced.",
  );
});

test("AC5: how many trials count, how many ran out of time and how many never started are in sight", async () => {
  await open("verdict-winner");
  expect(main().textContent).toContain(
    "Counted trials178 of 1802 ran out of time and score 0. 2 never started: the provider refused",
  );
});

test("AC6: without a validated scorer Overall is said to be correctness alone, and no grade has a place", async () => {
  await open("verdict-no-quality");
  expect(main().textContent).toContain(
    "Overall is correctness alone: the judge that graded the trials is not validated, so its grades are not shown.",
  );
  expect(rowsOf(/^Configurations$/)[0]).toBe(
    "ConfigurationCorrectnessOverall ↓CostTimeOut of time",
  );
  expect(screen.getAllByRole("table")).toHaveLength(3);
  expect(main().textContent).not.toContain("Judge");
});

test("a validated scorer's grades are shown by task, with how close the judge is to each configuration", async () => {
  await open("verdict-winner");
  expect(rowsOf(/^Configurations$/)[0]).toContain("Quality");
  const rows = rowsOf(/^quality Judge: judge-large$/);
  expect(rows[1]).toBe("JudgeSame modelSame companyOther company");
  expect(rows[2]).toBe("Ask for push notifications once0.860.730.58");
});

test("AC7: a try-out names nothing, says why, and shows what it measured", async () => {
  await open("verdict-try-out");
  expect(group("Highest quality")).toContain(
    "No recommendationThis is a try-out: one configuration with one trial for each task.",
  );
  expect(screen.queryByRole("group", { name: "Most efficient" })).toBeNull();
  expect(screen.queryByRole("group", { name: /Lowest cost/ })).toBeNull();
  expect(rowsOf(/^Configurations$/)[1]).toContain("0.6513 of 20");
});

test("AC9: a cost not known for every trial is said so, nothing rests on it, and it is not drawn", async () => {
  await open("verdict-unknown-cost");
  for (const name of ["Most efficient", "Lowest cost option"])
    expect(group(name)).toContain(
      "Not said: what balanced costs is not known for all of its trials",
    );
  expect(group("Cost not known")).toContain("known for 12 of 60 trials");
  expect(rowsOf(/^Configurations$/)[2]).toContain(
    "≥ $0.38Known for 12 of 60 trials",
  );
  expect(main().textContent).toContain(
    "Not drawn: balanced (cost known for 12 of 60 trials).",
  );
});

test("AC10: a task that failed in every configuration has a sign and counts as failed", async () => {
  await open("verdict-winner");
  expect(main().textContent).toContain(
    "Check this task Search the archived orders failed in every configuration. It counts as failed",
  );
  const rows = rowsOf(/^Task correctness Trials passed$/);
  expect(rows).toHaveLength(21);
  expect(rows.at(-1)).toBe(
    "Check this task: Search the archived orders0 of 30 of 30 of 3",
  );
  expect(rows.filter((row) => row?.includes("Check this task"))).toHaveLength(
    1,
  );
});

test("the chart is also a table with each likely range", async () => {
  await open("verdict-winner");
  expect(rowsOf(/^Correctness and cost: the numbers$/)).toContain(
    "balanced0.57, likely between 0.37 and 0.77$1.90",
  );
});

test("the run before and the run after are one press away; at the end of the list there is none", async () => {
  await open("verdict-winner");
  expect(
    within(main())
      .getByRole("link", { name: "Run before this one: b-close" })
      .getAttribute("href"),
  ).toBe(`/${SHOP.id}/benchmarks/checkout/b-close`);
  expect(screen.queryByRole("link", { name: /Run after this one/ })).toBeNull();
  expect(main().textContent).toContain("No run after this one");
});

test("nothing that does nothing yet is drawn", async () => {
  await open("verdict-winner");
  expect(within(main()).queryByRole("button", { name: /Open/ })).toBeNull();
  expect(main().querySelector('[aria-disabled="true"]')).toBeNull();
});

test("AC8: with no clear winner no word of the page names a best configuration", async () => {
  await open("verdict-no-winner");
  expect(main().textContent).toContain("No clear winner");
  expect(main().textContent).not.toMatch(/\bbest\b|highest overall/i);
});

test("each configuration says how many of its trials ran out of time", async () => {
  await open("verdict-winner");
  const rows = rowsOf(/^Configurations$/);
  expect(rows[1]).toMatch(/0Trials$/);
  expect(rows[3]).toMatch(/2Trials$/);
});
