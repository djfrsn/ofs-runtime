import { act, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import type { MeasureResponse } from "../../../../src/ui/server/api-types.ts";
import { ServicesProvider } from "../../data/services.tsx";
import { parseRoute } from "../../shell/routes.ts";
import { type FakeAnswer, fakeServices, json } from "../../testing/fakes.ts";
import { Measure, MeasureView } from "./measure-view.tsx";
import {
  measure,
  measureWithoutRun,
  PROVIDER_ERROR,
  run,
  runRow,
  scorer,
  trial,
} from "./samples.ts";

function grid(): HTMLElement {
  return screen.getByRole("table", {
    name: /Every trial of benchmark run/,
  });
}

/** The cell of a configuration (row) and a task (column) in the grid. */
function cell(configuration: string, column: number): HTMLElement {
  const row = within(grid()).getByRole("rowheader", {
    name: configuration,
  }).parentElement;
  if (row === null) throw new Error(`no row for ${configuration}`);
  const found = within(row).getAllByRole("cell")[column];
  if (found === undefined) throw new Error(`no cell ${column}`);
  return found;
}

function outcomeOf(element: HTMLElement): string | null {
  return (
    element
      .querySelector("[data-slot=outcome]")
      ?.getAttribute("data-outcome") ?? null
  );
}

function iconOf(element: HTMLElement): string | null {
  return (
    element
      .querySelector("[data-slot=outcome] [data-slot=icon]")
      ?.getAttribute("data-icon") ?? null
  );
}

function renderView(hash: string, answers: Map<string, FakeAnswer>) {
  const fakes = fakeServices(answers);
  const view = (route: string) => (
    <ServicesProvider services={fakes.services}>
      <MeasureView route={parseRoute(route)} />
    </ServicesProvider>
  );
  const rendered = render(view(hash));
  return {
    ...fakes,
    go: (next: string) => rendered.rerender(view(next)),
  };
}

test("?run= opens that run and marks its row, not the newest one", async () => {
  const older = "b-old111";
  const answers = new Map([
    [
      `/api/measure?run=${older}`,
      json(
        measure({
          runs: [runRow({ runId: "b-new111" }), runRow({ runId: older })],
          run: run({ runId: older, suite: { slug: "smoke", name: "Older" } }),
        }),
      ),
    ],
  ]);
  const { fetcher } = renderView(`#/measure?run=${older}`, answers);
  await screen.findByRole("heading", { name: `Older · ${older}` });
  expect(fetcher.asked).toEqual([`/api/measure?run=${older}`]);
  const shown = screen.getByRole("link", { name: older });
  expect(shown.getAttribute("aria-current")).toBe("true");
  expect(shown.getAttribute("href")).toBe(`#/measure?run=${older}`);
  expect(shown.closest("li")?.getAttribute("data-shown")).toBe("true");
  expect(within(shown.closest("li")!).getByText("shown below")).toBeTruthy();
  const newest = screen.getByRole("link", { name: "b-new111" });
  expect(newest.getAttribute("aria-current")).toBeNull();
  expect(newest.closest("li")?.getAttribute("data-shown")).toBeNull();
});

test("a trial that did not run is told apart from a failure, in words and in symbol", () => {
  render(<Measure data={measure()} />);
  const failed = cell("thrifty", 1);
  const refused = cell("fast", 1);
  expect(outcomeOf(failed)).toBe("fail");
  expect(iconOf(failed)).toBe("outcome-fail");
  expect(within(failed).getByText("fail")).toBeTruthy();
  expect(within(failed).getByText("failed checks: page")).toBeTruthy();
  expect(outcomeOf(refused)).toBe("not-run");
  expect(iconOf(refused)).toBe("outcome-not-run");
  expect(within(refused).getByText("not run")).toBeTruthy();
  expect(within(refused).queryByText("fail")).toBeNull();
  expect(within(refused).queryByText("error")).toBeNull();
  expect(within(refused).getByText(PROVIDER_ERROR)).toBeTruthy();
  expect(outcomeOf(cell("careful", 0))).toBe("pass");
  expect(iconOf(cell("careful", 0))).toBe("outcome-pass");
});

test("a pass rate carries the number of trials or verdicts behind it", () => {
  render(<Measure data={measure()} />);
  const configurations = screen.getByRole("table", {
    name: "Configurations of benchmark run b-73xj39",
  });
  const rows = within(configurations).getAllByRole("row");
  expect(rows[1]?.textContent).toContain("2/2 (100%)");
  expect(rows[2]?.textContent).toContain("1/2 (50%)");
  const clarity = screen.getByRole("article", { name: "Clarity" });
  expect(within(clarity).getByText("50%")).toBeTruthy();
  expect(within(clarity).getByText("over 2 verdicts (1 passed)")).toBeTruthy();
});

test("a scorer with no verdict has no pass rate: not reported, never 0%", () => {
  render(
    <Measure
      data={measure({
        scorers: [scorer({ verdicts: 0, passed: 0, passRate: null, last: [] })],
      })}
    />,
  );
  const card = screen.getByRole("article", { name: "Clarity" });
  expect(within(card).getByText("not reported")).toBeTruthy();
  expect(within(card).getByText("over 0 verdicts")).toBeTruthy();
  expect(within(card).getByText("Verdicts")).toBeTruthy();
  expect(
    within(card).getByText("No score of this scorer is in the log yet."),
  ).toBeTruthy();
  expect(card.textContent).not.toContain("0%");
});

test("every score of an unvalidated scorer says unvalidated; a validated one's say validated", () => {
  render(<Measure data={measure()} />);
  const clarity = screen.getByRole("article", { name: "Clarity" });
  const quality = screen.getByRole("article", { name: "Docs quality" });
  expect(within(clarity).getAllByText("unvalidated")).toHaveLength(3);
  expect(within(clarity).queryByText("validated")).toBeNull();
  expect(within(quality).getAllByText("validated")).toHaveLength(3);
  expect(within(clarity).getByText("(the judge gave no reason)")).toBeTruthy();
  expect(within(clarity).getByText("fail")).toBeTruthy();
  expect(
    within(clarity)
      .getByRole("link", { name: "t-ccb2wn" })
      .getAttribute("href"),
  ).toBe("#/task/t-ccb2wn");
  expect(
    within(quality).getByText(
      /^Agreement with a person’s labels: 100% on n=1, kappa not reported · thresholds n >= 1, agreement >= 50% · computed /,
    ),
  ).toBeTruthy();
});

test("a run id that does not exist says so, and shows no run", async () => {
  const unknown = "b-zzzzzz";
  const answers = new Map([
    [
      `/api/measure?run=${unknown}`,
      json(
        measureWithoutRun({
          runProblem: {
            runId: unknown,
            message: "no benchmark run of this id under any registered factory",
          },
        }),
      ),
    ],
  ]);
  renderView(`#/measure?run=${unknown}`, answers);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain(`Run ${unknown}`);
  expect(alert.textContent).toContain(
    "no benchmark run of this id under any registered factory",
  );
  expect(screen.queryByRole("table", { name: /Every trial/ })).toBeNull();
  expect(
    screen.getByRole("link", { name: "b-73xj39" }).getAttribute("aria-current"),
  ).toBeNull();
});

test("an address that is no run id is refused by the server, and the view says why", async () => {
  const answers = new Map([
    [
      "/api/measure?run=..%2Fetc",
      json({ error: 'not a benchmark run id: "../etc"' }, 400),
    ],
  ]);
  renderView("#/measure?run=../etc", answers);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("The measurements could not be loaded");
  expect(alert.textContent).toContain('not a benchmark run id: "../etc"');
});

test("a cost that was not reported says so, in a cell, a configuration and the chart", () => {
  render(<Measure data={measure()} />);
  const unreported = cell("fast", 0);
  expect(within(unreported).getByText(/not reported/)).toBeTruthy();
  expect(unreported.textContent).not.toContain("$0.0000");
  const configurations = screen.getByRole("table", {
    name: "Configurations of benchmark run b-73xj39",
  });
  const fast = within(configurations).getAllByRole("row")[3];
  expect(fast?.textContent).toContain("not reported");
  expect(fast?.textContent).not.toContain("$0");
  const thrifty = within(configurations).getAllByRole("row")[2];
  expect(thrifty?.textContent).toContain("$0.0135 (1 of 2 trials)");
  const omitted = document.querySelector("[data-chart=omitted]");
  expect(omitted?.textContent).toBe("fast — cost not reported");
  expect(document.querySelectorAll("[data-slot=chart-point]")).toHaveLength(2);
  expect(document.querySelector('[data-point="fast"]')).toBeNull();
  const table = screen.getByRole("table", {
    name: "The same values as the chart, as text.",
  });
  expect(table.textContent).toContain("$0.0391");
  expect(table.textContent).toContain("not reported");
});

test("the run list is made of links that Tab reaches; following one keeps the focus while it loads", async () => {
  const other = "b-old111";
  const both = [runRow(), runRow({ runId: other })];
  const answers = new Map([
    ["/api/measure", json(measure({ runs: both }))],
    [
      `/api/measure?run=${other}`,
      json(measure({ runs: both, run: run({ runId: other }) })),
    ],
  ]);
  const { go, fetcher } = renderView("#/measure", answers);
  const link = await screen.findByRole("link", { name: other });
  const list = screen.getByRole("list", {
    name: "Benchmark runs, newest first",
  });
  for (const anchor of within(list).getAllByRole("link")) {
    expect(anchor.tagName).toBe("A");
    expect(anchor.getAttribute("href")).toMatch(/^#\/measure\?run=b-/);
    expect(anchor.getAttribute("tabindex")).toBeNull();
  }
  act(() => link.focus());
  go(`#/measure?run=${other}`);
  expect(document.activeElement).toBe(link);
  await waitFor(() => expect(link.getAttribute("aria-current")).toBe("true"));
  expect(document.activeElement).toBe(link);
  expect(fetcher.asked).toEqual(["/api/measure", `/api/measure?run=${other}`]);
});

test("a new event reloads the view and keeps the reader's focus", async () => {
  const answers = new Map([["/api/measure", json(measure())]]);
  const { source, fetcher } = renderView("#/measure", answers);
  expect(screen.getByText("Loading the measurements…")).toBeTruthy();
  const link = await screen.findByRole("link", { name: "b-73xj39" });
  act(() => link.focus());
  answers.set(
    "/api/measure",
    json(measure({ scorers: [scorer({ verdicts: 3 })] })),
  );
  act(() => source.connection().onFactories());
  await screen.findByText("over 3 verdicts (1 passed)");
  expect(fetcher.asked).toHaveLength(2);
  expect(document.activeElement).toBe(link);
});

test("an answer of another form says where it differs", async () => {
  const answers = new Map([["/api/measure", json({ now: "x" })]]);
  renderView("#/measure", answers);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("not in the form this page reads");
});

test("a home with nothing measured says what to do", () => {
  render(<Measure data={measureWithoutRun({ scorers: [], runs: [] })} />);
  expect(screen.getByText("Nothing has been measured yet")).toBeTruthy();
  expect(screen.getByText("ofs score <task>")).toBeTruthy();
  expect(screen.getByText("ofs bench <suite>")).toBeTruthy();
});

test("no scorer, or no run, each says so beside what there is", () => {
  const { unmount } = render(<Measure data={measure({ scorers: [] })} />);
  expect(screen.getByText("No scorer has judged anything yet")).toBeTruthy();
  unmount();
  render(<Measure data={measureWithoutRun({ runs: [] })} />);
  expect(screen.getByText("No benchmark has run here yet")).toBeTruthy();
  expect(screen.getByRole("article", { name: "Clarity" })).toBeTruthy();
});

test("a run whose report cannot be read stays in the list with the reason", () => {
  const broken = runRow({
    runId: "b-broken1",
    problem: "report.json is not JSON",
  });
  delete broken.startedAt;
  render(
    <Measure
      data={measure({
        runs: [runRow(), broken],
      })}
    />,
  );
  const row = screen.getByRole("link", { name: "b-broken1" }).closest("li")!;
  expect(within(row).getByText("report unreadable")).toBeTruthy();
  expect(within(row).getByText("report.json is not JSON")).toBeTruthy();
  expect(within(row).getByText("· when it ran is not recorded")).toBeTruthy();
});

test("a configuration that did not run, several trials in a cell, and a cell with none", () => {
  const base = run();
  const judgeOnly = trial({ trial: 2, outcome: "judge-only" });
  delete judgeOnly.judge;
  const unexplained = trial({ trial: 3, outcome: "error", ran: false });
  delete unexplained.reason;
  const shown = run({
    configurations: [
      ...base.configurations,
      {
        name: "refused",
        overrides: "factory as declared",
        trials: 2,
        ran: 0,
        pass: 0,
        fail: 0,
        codePassRate: null,
        notRunReason: "the provider refused every turn",
        costUsd: null,
        costReported: 0,
        meanDurationMs: null,
      },
    ],
    cells: [
      {
        configuration: "careful",
        task: "hello",
        trials: [trial(), judgeOnly, unexplained],
      },
    ],
    chart: { points: [], omitted: [] },
  });
  delete shown.startedAt;
  delete shown.endedAt;
  delete shown.judgeModel;
  render(<Measure data={measure({ run: shown })} />);
  const several = cell("careful", 0);
  expect(within(several).getByText("trial 2:")).toBeTruthy();
  expect(within(several).getByText("judge-only")).toBeTruthy();
  expect(
    several.querySelectorAll("[data-outcome=other] [data-icon=outcome-other]"),
  ).toHaveLength(1);
  expect(
    within(several).getByText(
      "the report says error and that nothing was measured",
    ),
  ).toBeTruthy();
  expect(
    within(cell("thrifty", 0)).getByText(
      "the report holds no trial of this configuration and task",
    ),
  ).toBeTruthy();
  const configurations = screen.getByRole("table", {
    name: "Configurations of benchmark run b-73xj39",
  });
  const refused = within(configurations).getAllByRole("row")[4]!;
  expect(within(refused).getByText("not run")).toBeTruthy();
  expect(
    within(refused).getByText("the provider refused every turn"),
  ).toBeTruthy();
  expect(screen.getByText(/nothing to draw/)).toBeTruthy();
  expect(
    screen.getByText(
      "Suite smoke of docs-site, target worker implementer, 1 trial per task",
    ),
  ).toBeTruthy();
});

test("the judge stands apart, and the report on disk is a command to copy", () => {
  render(<Measure data={measure()} />);
  const judge = document.querySelector("[data-bench=judge]");
  expect(judge?.textContent).toBe(
    "5 verdicts on model fixture-judge, cost $0.0210 over 5 judge turns that reported one. Kept apart from the configurations’ cost above, never counted in it.",
  );
  expect(
    screen.getByText("ofs bench report b-73xj39 --factory docs-site"),
  ).toBeTruthy();
  expect(
    screen.getByText(/factories\/docs-site-1\/bench\/runs\/b-73xj39\//),
  ).toBeTruthy();
});

test("text from a run file that holds markup is shown as text", () => {
  const data: MeasureResponse = measure({
    scorers: [scorer({ name: "<b>bold</b>", state: "<img src=x>" })],
  });
  const { container } = render(<Measure data={data} />);
  expect(container.querySelector("script")).toBeNull();
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("b")).toBeNull();
  expect(screen.getByText("<b>bold</b>")).toBeTruthy();
  expect(screen.getByText("<img src=x>")).toBeTruthy();
  expect(container.textContent).toContain("<script>alert(1)</script>");
});
