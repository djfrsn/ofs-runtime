import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  emptyNumbers,
  SAMPLE_DEFINITIONS,
  sampleGroup,
  sampleNumbers,
} from "./numbers-sample.ts";
import { NumbersBody } from "./numbers-view.tsx";

const DEFINITION = new Map(Object.entries(SAMPLE_DEFINITIONS));

/** The tile of one number, by the key the view marks it with. */
function tile(id: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`li[data-number="${id}"]`);
  if (found === null) throw new Error(`no number ${id}`);
  return found;
}

function valueOf(id: string): string {
  return (
    tile(id).querySelector('[data-slot="number-value"]')?.textContent ?? ""
  );
}

test("every number of the fixture is shown in the current page's words, with its definition and its sample", () => {
  render(<NumbersBody data={sampleNumbers()} />);
  const expected: ReadonlyArray<readonly [string, string]> = [
    ["completed", "5"],
    ["failed", "1"],
    ["cancelled", "1"],
    ["costSum", "$0.73"],
    ["costMedian", "$0.12"],
    ["costTasksNotReported", "0"],
    ["costTurnsNotReported", "9"],
    ["gateAnswers", "8"],
    ["gateAnswersPerson", "1"],
    ["gateAnswersNonInteractive", "7"],
    ["kickbacks", "1"],
    ["retries", "1"],
    ["cancels", "1"],
    ["clean", "43%"],
    ["ttcMedian", "50s"],
    ["ttcP90", "4h 30m"],
    ["rejectedOutputs", "7"],
  ];
  for (const [id, value] of expected) {
    expect(valueOf(id)).toBe(value);
    const definition = tile(id).querySelector(
      '[data-slot="number-definition"]',
    );
    expect(definition?.textContent).toBe(DEFINITION.get(id));
    expect(
      tile(id).querySelector('[data-slot="number-sample"]')?.textContent,
    ).not.toBe("");
  }
  expect(within(tile("completed")).getByText("of 7 tasks that finished"));
  expect(within(tile("clean")).getByText("of 7 tasks that finished"));
  expect(within(tile("gateAnswers")).getByText("1.14 per task")).toBeTruthy();
  expect(screen.getByText(SAMPLE_DEFINITIONS.rework).dataset["number"]).toBe(
    "reworkMeaning",
  );
  expect(screen.getByText("def denials")).toBeTruthy();
  expect(screen.getByText("All tasks that finished · 7 tasks")).toBeTruthy();
});

test("a number links to exactly the tasks behind it; a number behind no task is no link", () => {
  render(<NumbersBody data={sampleNumbers()} />);
  const link = screen.getByRole("link", {
    name: "Completed: 5. Show the tasks behind it.",
  });
  expect(link.getAttribute("href")).toBe(
    "#/tasks?ids=t-7ser7n%2Ct-e6apgq%2Ct-rznhuw%2Ct-wrk3mc%2Ct-xdjm52",
  );
  expect(within(tile("costTasksNotReported")).queryByRole("link")).toBeNull();
  expect(
    screen
      .getByRole("link", { name: "change-file: 6. Show the tasks behind it." })
      .getAttribute("href"),
  ).toBe("#/tasks?ids=t-rznhuw");
});

test("a cost over turns of which some reported none says how many reported none", () => {
  render(<NumbersBody data={sampleNumbers()} />);
  expect(
    within(tile("costSum")).getByText("9 turns reported no cost"),
  ).toBeTruthy();
  expect(
    within(tile("costSum")).getByText(
      "over 5 of 5 completed tasks: those that reported a cost",
    ),
  ).toBeTruthy();
  expect(
    within(tile("costTurnsNotReported")).getByText("9 turns reported no cost"),
  ).toBeTruthy();
  // Nothing was estimated in this sample, so the estimate stands as "not reported", never $0.00.
  expect(valueOf("costEstimated")).toBe("not reported");
});

test("an estimated cost stands beside the sum, marked as an estimate", () => {
  const group = sampleGroup({
    cost: {
      sum: { value: 0.7313, tasks: ["t-a"] },
      median: { value: 0.1201, tasks: ["t-a"] },
      estimated: { value: 0.0124, tasks: ["t-b"] },
      turnsEstimated: { value: 2, tasks: ["t-b"] },
      tasksNotReported: { value: 0, tasks: [] },
      turnsNotReported: { value: 3, tasks: ["t-c"] },
    },
  });
  render(<NumbersBody data={sampleNumbers({ total: group })} />);
  // Its own number, with the `~` that says it is not a figure an adapter reported.
  expect(valueOf("costEstimated")).toBe("~$0.01");
  // And the sum says how much is estimated beside it, with the gap it still has.
  expect(
    within(tile("costSum")).getByText(
      "~$0.01 estimated from token prices over 2 turns · 3 turns reported no cost",
    ),
  ).toBeTruthy();
  // The sum itself is still only what the adapters reported.
  expect(valueOf("costSum")).toBe("$0.73");
});

test("a number that cannot be computed says why and is never a zero", () => {
  const group = sampleGroup({
    completed: { value: 0, tasks: [] },
    cost: {
      sum: { value: null, tasks: [] },
      median: { value: null, tasks: [] },
      estimated: { value: null, tasks: [] },
      turnsEstimated: { value: null, tasks: [] },
      tasksNotReported: { value: 0, tasks: [] },
      turnsNotReported: { value: null, tasks: [] },
    },
    clean: { share: { value: null, tasks: [] }, of: 0 },
    timeToCompletion: {
      median: { value: null, tasks: [] },
      p90: { value: null, tasks: [] },
    },
  });
  render(<NumbersBody data={sampleNumbers({ total: group })} />);
  for (const [id, none] of [
    ["costSum", "completed"],
    ["costMedian", "completed"],
    ["clean", "finished"],
    ["ttcMedian", "completed"],
    ["ttcP90", "completed"],
  ] as const) {
    expect(valueOf(id)).toBe("not reported");
    expect(tile(id).dataset["missing"]).toBe("true");
    expect(
      within(tile(id)).getByText(
        `No task ${none} in this range, so there is nothing to compute it over.`,
      ),
    ).toBeTruthy();
  }
  expect(valueOf("costTurnsNotReported")).toBe("not reported");
  expect(
    within(tile("costTurnsNotReported")).getByText("The log reported none."),
  ).toBeTruthy();
  expect(document.body.textContent).not.toContain("$0.00");
  expect(within(tile("clean")).queryByText("0%")).toBeNull();
});

test("a time the log did not report for completed tasks does not claim none completed", () => {
  const group = sampleGroup({
    timeToCompletion: {
      median: { value: null, tasks: [] },
      p90: { value: 50_000, tasks: ["t-1"] },
    },
    clean: { share: { value: null, tasks: [] }, of: 5 },
  });
  render(<NumbersBody data={sampleNumbers({ total: group })} />);
  expect(valueOf("ttcMedian")).toBe("not reported");
  expect(
    within(tile("ttcMedian")).getByText("The log reported none."),
  ).toBeTruthy();
  expect(
    within(tile("clean")).getByText("The log reported none."),
  ).toBeTruthy();
  expect(within(tile("ttcP90")).queryByText("The log reported none.")).toBe(
    null,
  );
});

test("costs no completed task reported say so, and link to the completed tasks", () => {
  const group = sampleGroup({
    cost: {
      sum: { value: null, tasks: ["t-a", "t-b"] },
      median: { value: null, tasks: [] },
      estimated: { value: null, tasks: [] },
      turnsEstimated: { value: null, tasks: [] },
      tasksNotReported: { value: 2, tasks: ["t-a", "t-b"] },
      turnsNotReported: { value: 4, tasks: ["t-a", "t-b"] },
    },
  });
  render(<NumbersBody data={sampleNumbers({ total: group })} />);
  expect(valueOf("costSum")).toBe("not reported");
  expect(
    within(tile("costSum")).getByText(
      "None of the 5 completed tasks reported a cost.",
    ),
  ).toBeTruthy();
  expect(within(tile("costSum")).getByText("over 5 completed tasks"));
  expect(within(tile("costSum")).queryByText("4 turns reported no cost")).toBe(
    null,
  );
  expect(
    screen
      .getByRole("link", {
        name: "Sum: not reported. Show the tasks behind it.",
      })
      .getAttribute("href"),
  ).toBe("#/tasks?ids=t-a%2Ct-b");
});

test("every chart has its table form with the same values, and a value not reported is not drawn", () => {
  const total = sampleGroup({
    rework: {
      ...sampleGroup().rework,
      stages: [
        { name: "implement", value: 2, tasks: ["t-1"] },
        { name: "review", value: null, tasks: [] },
      ],
    },
  });
  render(<NumbersBody data={sampleNumbers({ total })} />);
  const charts = screen.getAllByRole("img");
  expect(charts.map((chart) => chart.getAttribute("aria-label"))).toEqual([
    "Stage visits above one, by stage: a chart of the table that follows it",
    "Failed checks by name: a chart of the table that follows it",
    "Permission denials by the class of the request: a chart of the table that follows it",
  ]);
  for (const chart of charts) {
    const figure = chart.closest('[data-slot="numbers-named"]');
    const table = figure?.querySelector("table") ?? null;
    if (table === null) {
      throw new Error("a chart with no table");
    }
    const drawn = [...chart.querySelectorAll('[data-slot="chart-row"]')].map(
      (row) => [
        row.querySelector("title")?.textContent,
        row.querySelector('[data-slot="chart-value"]')?.textContent,
      ],
    );
    const listed = [...table.querySelectorAll("tbody tr")]
      .map((row) => Array.from(row.querySelectorAll("th, td")))
      .filter((cells) => cells[1]?.textContent !== "not reported")
      .map((cells) => [
        cells[0]?.querySelector('[data-slot="denial-name"]')?.textContent ??
          cells[0]?.textContent,
        cells[1]?.textContent,
      ]);
    expect(drawn).toEqual(listed);
    expect(drawn.length).toBeGreaterThan(0);
  }
  expect(screen.getByText("Not drawn, not reported: review")).toBeTruthy();
});

test("a split shows each group in its own block and a stacked chart of how its tasks finished", () => {
  const data = sampleNumbers({
    split: "adapter",
    groups: [
      sampleGroup({
        key: "claude-code",
        tasks: 5,
        completed: { value: 3, tasks: ["t-a", "t-b", "t-c"] },
      }),
      sampleGroup({
        key: "codex",
        tasks: 2,
        completed: { value: 2, tasks: ["t-x", "t-y"] },
        failed: { value: 0, tasks: [] },
        cancelled: { value: 0, tasks: [] },
      }),
    ],
  });
  render(<NumbersBody data={data} />);
  expect(
    screen.getByRole("heading", { name: "Adapter: claude-code — 5 tasks" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("heading", { name: "Adapter: codex — 2 tasks" }),
  ).toBeTruthy();
  const split = screen.getByRole("region", { name: "By adapter" });
  const chart = within(split).getByRole("img");
  const totals = [...chart.querySelectorAll('[data-slot="chart-value"]')].map(
    (text) => text.textContent,
  );
  expect(totals).toEqual(["5", "2"]);
  const legend = split.querySelector('[data-slot="chart-legend"]');
  expect(legend?.textContent).toBe("completedfailedcancelled");
  const rows = [...split.querySelectorAll("tbody tr")].map((row) =>
    [...row.querySelectorAll("td")].map((cell) => cell.textContent),
  );
  expect(rows).toEqual([
    ["claude-code", "5", "3", "1", "1"],
    ["codex", "2", "2", "0", "0"],
  ]);
  // Each part of a bar is the cell of its row and its column, and the value beside it the Tasks.
  const drawn = [...chart.querySelectorAll('[data-slot="chart-row"]')].map(
    (row) =>
      [
        row.querySelector("text title")?.textContent,
        row.querySelector('[data-slot="chart-value"]')?.textContent,
      ].concat(
        Array.from(
          row.querySelectorAll('rect[data-slot="chart-bar"]'),
          (rect) => rect.querySelector("title")?.textContent?.split(": ")[1],
        ),
      ),
  );
  expect(drawn).toEqual([
    [
      "claude-code",
      "5",
      "3 tasks completed",
      "1 task failed",
      "1 task cancelled",
    ],
    ["codex", "2", "2 tasks completed", "0 tasks failed", "0 tasks cancelled"],
  ]);
  const hatched = chart.querySelector('rect[data-series="1"]');
  expect(hatched?.getAttribute("fill")).toMatch(/^url\(#numbers-hatch-/);
});

test("refused requests are one line per class, and open on the requests as they were asked, as text", () => {
  const { container } = render(<NumbersBody data={sampleNumbers()} />);
  const names = [
    ...container.querySelectorAll('[data-slot="denial-name"]'),
  ].map((name) => name.textContent);
  expect(names).toEqual(["echo", "rm"]);
  expect(
    screen.getByText('echo "<script>alert(1)</script>" > index.html'),
  ).toBeTruthy();
  expect(container.querySelector("script")).toBeNull();
  expect(screen.getAllByText("1 example")).toHaveLength(2);
  // Why, under the class; nothing for a class whose events recorded no reason.
  expect(
    [...container.querySelectorAll('[data-slot="denial-reason"]')].map(
      (reason) => reason.textContent,
    ),
  ).toEqual([
    "2 × destructive command outside the workspace",
    "1 × no deploys from agents",
  ]);
});

test("a range in which nothing finished says so, shows no number, and offers the next wider range", () => {
  const data = emptyNumbers({
    factory: "docs-2",
    split: "model",
    wider: { kind: "7d", label: "7 days", tasks: 7 },
  });
  const { container } = render(<NumbersBody data={data} />);
  expect(
    screen.getByText("No task finished in this range (today)"),
  ).toBeTruthy();
  expect(
    screen.getByText(
      "Nothing finished between 2026-03-08 and 2026-03-08, so there is nothing to count. 7 tasks finished in this scope in all.",
    ),
  ).toBeTruthy();
  expect(container.querySelector('[data-slot="number"]')).toBeNull();
  expect(container.querySelector("table")).toBeNull();
  const wider = screen.getByRole("link", { name: "Show 7 days" });
  expect(wider.getAttribute("href")).toBe(
    "#/numbers?range=7d&factory=docs-2&split=model",
  );
  expect(screen.getByText("— 7 tasks finished in it.")).toBeTruthy();
});

test("an empty range with no wider one, a scope where nothing finished, a store that cannot be read", () => {
  const { rerender } = render(<NumbersBody data={emptyNumbers()} />);
  expect(
    screen.getByText("No wider range has anything either: another scope does."),
  ).toBeTruthy();
  rerender(
    <NumbersBody
      data={emptyNumbers({
        range: { ...sampleNumbers().range },
        finishedEver: 0,
      })}
    />,
  );
  expect(screen.getByText("No task has finished here yet")).toBeTruthy();
  expect(screen.getByText('ofs run "<what you want done>"')).toBeTruthy();
  rerender(
    <NumbersBody
      data={emptyNumbers({
        unreadable: {
          kind: "schema",
          message:
            "the state of docs-site is schema 99, newer than this runtime",
        },
      })}
    />,
  );
  expect(
    screen.getByText("No numbers: the state of this factory cannot be read"),
  ).toBeTruthy();
  expect(screen.getByText(/newer than this runtime/)).toBeTruthy();
  expect(document.querySelector('[data-slot="number"]')).toBeNull();
});

test("nothing to list says so in words: no stage twice, no failed check, no refused request", () => {
  const total = sampleGroup({
    rework: {
      stages: [],
      rejectedOutputs: { value: 0, tasks: [] },
      failedChecks: [],
    },
  });
  const denial = { name: "curl", value: 1, tasks: [], examples: [] };
  const { rerender } = render(
    <NumbersBody data={sampleNumbers({ total, denials: [] })} />,
  );
  expect(
    screen.getByText("No stage was entered twice in this range."),
  ).toBeTruthy();
  expect(screen.getByText("No check failed in this range.")).toBeTruthy();
  expect(
    screen.getByText("No tool request was refused in this range."),
  ).toBeTruthy();
  expect(screen.queryByRole("img")).toBeNull();
  rerender(<NumbersBody data={sampleNumbers({ total, denials: [denial] })} />);
  expect(screen.queryByText(/example/)).toBeNull();
  expect(screen.queryByRole("link", { name: /^curl/ })).toBeNull();
});

test("under a split, a group whose count was not reported is listed under the chart, not drawn", () => {
  const data = sampleNumbers({
    split: "worker",
    groups: [
      sampleGroup({ key: "builder" }),
      sampleGroup({ key: "not recorded", failed: { value: null, tasks: [] } }),
    ],
  });
  render(<NumbersBody data={data} />);
  const split = screen.getByRole("region", { name: "By worker" });
  expect(
    within(split).getByText("Not drawn, not reported: not recorded"),
  ).toBeTruthy();
  expect(within(split).getAllByText("not reported").length).toBeGreaterThan(0);
});

test("the median cost says what it is over once; the named tables keep their captions for a screen reader only", () => {
  render(<NumbersBody data={sampleNumbers()} />);
  expect(tile("costMedian").querySelector('[data-slot="number-note"]')).toBe(
    null,
  );
  const captions = [
    ...document.querySelectorAll('[data-number] [data-slot="table-caption"]'),
  ];
  expect(captions.map((caption) => caption.className)).toEqual([
    "sr-only",
    "sr-only",
    "sr-only",
  ]);
  expect(
    screen.getByRole("table", { name: "Failed checks by name" }),
  ).toBeTruthy();
});

test("the link to a wider range is inside the empty state", () => {
  render(
    <NumbersBody
      data={emptyNumbers({ wider: { kind: "7d", label: "7 days", tasks: 7 } })}
    />,
  );
  const link = screen.getByRole("link", { name: "Show 7 days" });
  expect(link.closest('[data-slot="empty"]')).not.toBeNull();
});
