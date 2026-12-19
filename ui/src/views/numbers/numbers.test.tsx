import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { ServicesProvider } from "../../data/services.tsx";
import { parseRoute } from "../../shell/routes.ts";
import { type FakeAnswer, fakeServices, json } from "../../testing/fakes.ts";
import { NumbersBody, NumbersView } from "./numbers-view.tsx";
import {
  emptyNumbers,
  SAMPLE_DEFINITIONS,
  sampleGroup,
  sampleNumbers,
} from "./numbers-sample.ts";

const DEFINITION = new Map(Object.entries(SAMPLE_DEFINITIONS));

afterEach(() => {
  window.history.replaceState(null, "", "#/");
});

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
    ["clean", "60%"],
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
  expect(within(tile("clean")).getByText("of 5 completed tasks in this range"));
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
});

test("a number that cannot be computed says why and is never a zero", () => {
  const group = sampleGroup({
    completed: { value: 0, tasks: [] },
    cost: {
      sum: { value: null, tasks: [] },
      median: { value: null, tasks: [] },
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
  for (const id of ["costSum", "costMedian", "clean", "ttcMedian", "ttcP90"]) {
    expect(valueOf(id)).toBe("not reported");
    expect(tile(id).dataset["missing"]).toBe("true");
    expect(
      within(tile(id)).getByText(
        "No task completed in this range, so there is nothing to compute it over.",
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

test("costs no completed task reported say so, and link to the completed tasks", () => {
  const group = sampleGroup({
    cost: {
      sum: { value: null, tasks: ["t-a", "t-b"] },
      median: { value: null, tasks: [] },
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
    const drawn = [
      ...chart.querySelectorAll('[data-slot="numbers-chart-row"]'),
    ].map((row) => [
      row.querySelector("title")?.textContent,
      row.querySelector('[data-slot="numbers-chart-value"]')?.textContent,
    ]);
    const listed = [...table.querySelectorAll("tbody tr")]
      .map((row) => Array.from(row.querySelectorAll("td")))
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
      sampleGroup({ key: "claude-code", tasks: 5 }),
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
  const totals = [
    ...chart.querySelectorAll('[data-slot="numbers-chart-value"]'),
  ].map((text) => text.textContent);
  expect(totals).toEqual(["7", "2"]);
  const legend = split.querySelector('[data-slot="numbers-legend"]');
  expect(legend?.textContent).toBe("completedfailedcancelled");
  const rows = [...split.querySelectorAll("tbody tr")].map((row) =>
    [...row.querySelectorAll("td")].map((cell) => cell.textContent),
  );
  expect(rows).toEqual([
    ["claude-code", "5", "5", "1", "1"],
    ["codex", "2", "2", "0", "0"],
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

function mount(hash: string, answers: Map<string, FakeAnswer>) {
  window.history.replaceState(null, "", hash);
  const fake = fakeServices(answers);
  const view = render(
    <ServicesProvider services={fake.services}>
      <NumbersView route={parseRoute(hash)} />
    </ServicesProvider>,
  );
  const rerender = (next: string) => {
    window.history.replaceState(null, "", next);
    view.rerender(
      <ServicesProvider services={fake.services}>
        <NumbersView route={parseRoute(next)} />
      </ServicesProvider>,
    );
  };
  return { ...fake, rerender };
}

function select(id: string): HTMLSelectElement {
  const found = document.querySelector(`#${id}`);
  if (!(found instanceof HTMLSelectElement)) throw new Error(`no ${id}`);
  return found;
}

test("the controls read the address, ask the server for it, and write each change back", async () => {
  const answers = new Map([
    ["/api/numbers?range=all&split=adapter", json(sampleNumbers())],
    [
      "/api/numbers?range=all&factory=docs-2&split=adapter",
      json(sampleNumbers()),
    ],
    [
      "/api/numbers?range=30d&factory=docs-2&split=adapter",
      json(emptyNumbers()),
    ],
  ]);
  const { fetcher } = mount("#/numbers?range=all&split=adapter", answers);
  expect(screen.getByText("Loading the numbers…")).toBeTruthy();
  await screen.findByText("All tasks that finished · 7 tasks");
  expect(select("n-range").value).toBe("all");
  expect(select("n-factory").value).toBe("");
  expect(select("n-split").value).toBe("adapter");
  expect(screen.getByRole("status").textContent).toBe(
    "7 tasks finished in this range · all time · first finished 2026-03-02, last finished 2026-03-07",
  );
  expect(screen.getByText(/One registered factory, or every/)).toBeTruthy();

  fireEvent.change(select("n-factory"), { target: { value: "docs-2" } });
  await waitFor(() =>
    expect(window.location.hash).toBe(
      "#/numbers?range=all&factory=docs-2&split=adapter",
    ),
  );
  fireEvent.change(select("n-range"), { target: { value: "30d" } });
  await screen.findByText("No task finished in this range (today)");
  expect(window.location.hash).toBe(
    "#/numbers?range=30d&factory=docs-2&split=adapter",
  );
  expect(fetcher.asked).toEqual([...answers.keys()]);
  expect(select("n-range").value).toBe("30d");
});

test("an address with no or unknown controls is read as the defaults and written out in full", async () => {
  const answers = new Map([["/api/numbers?range=7d", json(sampleNumbers())]]);
  mount("#/numbers?range=forever&split=colour", answers);
  await screen.findByText("All tasks that finished · 7 tasks");
  expect(select("n-range").value).toBe("7d");
  expect(select("n-split").value).toBe("none");
  expect(window.location.hash).toBe("#/numbers?range=7d");
  fireEvent.change(select("n-split"), { target: { value: "worker" } });
  fireEvent.change(select("n-split"), { target: { value: "none" } });
  expect(window.location.hash).toBe("#/numbers?range=7d");
});

test("an address changed from outside (a link, the navigation) moves the controls with it", async () => {
  const answers = new Map([
    ["/api/numbers?range=today", json(emptyNumbers())],
    ["/api/numbers?range=7d", json(sampleNumbers())],
  ]);
  const { rerender } = mount("#/numbers?range=today", answers);
  await screen.findByText("No task finished in this range (today)");
  rerender("#/numbers?range=7d");
  await screen.findByText("All tasks that finished · 7 tasks");
  expect(select("n-range").value).toBe("7d");
});

test("a reload on a new event keeps an open disclosure, and a failed reload keeps what is shown", async () => {
  const answers = new Map([["/api/numbers?range=all", json(sampleNumbers())]]);
  const { source, fetcher } = mount("#/numbers?range=all", answers);
  await screen.findByText("All tasks that finished · 7 tasks");
  const details = screen.getAllByText("1 example")[1]?.closest("details");
  if (details === null || details === undefined) throw new Error("no details");
  details.open = true;
  const link = screen.getByRole("link", {
    name: "Completed: 5. Show the tasks behind it.",
  });
  link.focus();
  answers.set(
    "/api/numbers?range=all",
    json(sampleNumbers({ tasks: 8, total: sampleGroup({ tasks: 8 }) })),
  );
  source.connection().onFactories();
  await screen.findByText("All tasks that finished · 8 tasks");
  expect(details.isConnected).toBe(true);
  expect(details.open).toBe(true);
  expect(document.activeElement).toBe(link);
  answers.set("/api/numbers?range=all", json({ error: "gone" }, 500));
  source.connection().onFactories();
  await waitFor(() => expect(fetcher.asked).toHaveLength(3));
  expect(screen.getByText("All tasks that finished · 8 tasks")).toBeTruthy();
});

test("a first load that fails says why; a choice that fails keeps the controls", async () => {
  const answers = new Map([
    ["/api/numbers?range=7d", json({ error: "the home cannot be read" }, 500)],
  ]);
  mount("#/numbers", answers);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("The numbers could not be loaded");
  expect(alert.textContent).toContain("the home cannot be read");
  answers.set("/api/numbers?range=7d", json(sampleNumbers()));
  answers.set("/api/numbers?range=7d&factory=docs-2", json({ now: 1 }));
  const second = mount("#/numbers", answers);
  await screen.findByText("All tasks that finished · 7 tasks");
  fireEvent.change(select("n-factory"), { target: { value: "docs-2" } });
  const failed = await screen.findByText("These numbers could not be loaded");
  expect(failed).toBeTruthy();
  expect(select("n-factory").value).toBe("docs-2");
  expect(second.fetcher.asked).toContain(
    "/api/numbers?range=7d&factory=docs-2",
  );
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
