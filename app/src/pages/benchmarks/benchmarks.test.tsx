/** What the Benchmarks page says, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { BENCH } from "./benchmarks.bench.ts";
import { trialsCsv } from "./figures.ts";
import { suitesOf } from "./benchmarks.tsx";
import { RUN, SHOP } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Every path the page asked of the server, in order. */
let asked: string[] = [];

async function open(state: string) {
  const server = seededServer(`benchmarks/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  asked = [];
  const ask: typeof server.services.ask = (path, ...rest) => {
    asked.push(path);
    return server.services.ask(path, ...rest);
  };
  render(<Shell services={{ ...server.services, ask }} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./benchmarks.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const words = () => main().textContent;
const table = (name: string) => within(main()).getByRole("table", { name });
const rowsOf = (name: string) =>
  within(table(name))
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.textContent);

test("every state of the bench opens the page", () => {
  for (const id of BENCH.keys())
    expect(seededServer(`benchmarks/${id}`), id).toBeDefined();
});

test("the runs of the suite are listed, each leading to its result", async () => {
  await open("runs");
  const rows = rowsOf("Benchmark runs");
  expect(rows).toHaveLength(3);
  expect(rows[0]).toContain("b-k3m9qa");
  expect(rows[0]).toContain("Succeeded");
  expect(rows[0]).toContain("41m");
  // The time of day is the reader's own, so the hour is whatever the machine's zone makes it.
  expect(rows[0]).toMatch(/Jan 1[01], \d{2}:\d{2}/);
  expect(rows[0]).toContain("≥ $7.56");
  expect(rows[2]).toContain("Failed");
  expect(words()).not.toContain("b-elsewhere");
  expect(
    screen.getByRole("link", { name: "b-k3m9qa" }).getAttribute("href"),
  ).toBe(`/${SHOP.id}/benchmarks/checkout/b-k3m9qa`);
  expect(words()).toContain(
    "The runner runs a queued benchmark where the tasks leave room.",
  );
  expect(words()).toContain(
    "Succeeded: the run wrote its report. Failed: a configuration measured nothing, or the report cannot be read.",
  );
});

test("a run that waits, goes on or was cancelled is not shown as failed", async () => {
  await open("queued-runs");
  const rows = rowsOf("Benchmark runs").slice(0, 4);
  expect(rows).toEqual([
    expect.stringContaining("Queued"),
    expect.stringContaining("Running"),
    expect.stringContaining("Cancelling"),
    expect.stringContaining("Cancelled"),
  ]);
  expect(rows.join("")).not.toContain("Failed");
});

test("a run that goes on says that its result comes, and is no error", async () => {
  await open("result-going-on");
  expect(words()).toContain(
    "This run is running: its result is written when it ends.",
  );
  expect(words()).not.toContain("cannot be shown");
});

test("the suite is chosen above its tabs, which count what is under them", async () => {
  await open("runs");
  expect(words()).toContain("1 of 2 suites");
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Runs 3",
    "Tasks 4",
    "Config 3",
  ]);
  expect(
    screen.getByRole("button", { name: /Checkout changes/ }),
  ).toBeDefined();
  expect(within(main()).getByRole("heading", { level: 1 }).textContent).toBe(
    "Checkout changes",
  );
});

test("another suite is another address: its own runs, tasks and configurations", async () => {
  await open("second-suite");
  expect(words()).toContain("2 of 2 suites");
  // The report that cannot be read names no suite: it is listed with each.
  expect(rowsOf("Benchmark runs")).toHaveLength(1);
  fireEvent.click(screen.getByRole("tab", { name: /^Tasks/ }));
  await pass();
  expect(rowsOf("Tasks of the suite")[0]).toContain("an empty folder");
});

test("another suite is chosen from the menu above the tabs", async () => {
  await open("runs");
  fireEvent.click(screen.getByRole("button", { name: /Checkout changes/ }));
  await pass();
  fireEvent.click(screen.getByRole("menuitemradio", { name: /Smoke/ }));
  await pass();
  // The workbench keeps the address of its state: what the page shows says which suite it is.
  expect(words()).toContain("2 of 2 suites");
});

test("Run leads to the form that plans a run of the suite; editing a suite is off", async () => {
  await open("second-suite");
  expect(screen.getByRole("link", { name: "Run" })).toHaveProperty(
    "pathname",
    "/storefront-00000001/benchmarks/smoke/new",
  );
  expect(
    screen
      .getByRole("button", { name: /Edit suite/ })
      .getAttribute("aria-disabled"),
  ).toBe("true");
});

test("the tasks say where each starts and what proves it; the configurations what each overrides", async () => {
  await open("runs");
  fireEvent.click(screen.getByRole("tab", { name: /^Tasks/ }));
  await pass();
  const tasks = rowsOf("Tasks of the suite");
  expect(tasks).toHaveLength(4);
  expect(tasks[0]).toContain("Ask for push notifications once");
  expect(tasks[0]).toContain("push-opt-in");
  expect(tasks[0]).toContain("example-org/storefront @ 3f2a9c1");
  expect(tasks[0]).toContain("1 check passes");
  fireEvent.click(screen.getByRole("tab", { name: /^Config/ }));
  await pass();
  const configurations = rowsOf("Configurations of the suite");
  expect(configurations[0]).toBe(
    "high-quality–As the factory has itmodel-largeimplementer",
  );
  expect(configurations[2]).toBe("fastopencodemodel-smallimplementer");
  expect(words()).toContain("benchmarks/checkout/suite.yaml");
});

test("no suite and no run: the page says what a suite is", async () => {
  await open("no-suite");
  expect(words()).toContain(
    "This factory declares no benchmark suite, and none has run.",
  );
});

test("a suite that never ran says so", async () => {
  await open("no-run");
  expect(words()).toContain("This suite has not been run yet.");
});

test("a server that gives neither the suites nor what a run cost: the runs are listed all the same", async () => {
  await open("fields-absent");
  // No row says which folder its suite is in: the suite is told by its name.
  expect(words()).toContain("1 of 1 suite");
  expect(rowsOf("Benchmark runs")).toHaveLength(3);
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Runs 3",
    "Tasks",
    "Config",
  ]);
});

/** A row of the list of runs, of a suite that no file declares. */
const row = (runId: string, suiteSlug?: string) => ({
  factory: { id: "shop-1" },
  runId,
  suite: "Old suite",
  configurations: 1,
  tasks: 1,
  trials: 1,
  ...(suiteSlug !== undefined && { suiteSlug }),
});

test("a suite that only a run's report names is one to choose", () => {
  const shown = suitesOf({
    now: "",
    runs: [row("b-1", "old"), row("b-2", "old")],
    suites: [],
    run: undefined,
    runProblem: undefined,
  });
  expect(shown).toEqual([
    { slug: "old", name: "Old suite", declared: undefined },
  ]);
});

test("the result of a run has the board's cards in its order", async () => {
  await open("result");
  const cards = within(main())
    .getAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);
  expect(within(main()).getByRole("heading", { level: 1 }).textContent).toBe(
    "b-k3m9qa",
  );
  expect(cards).toEqual([
    "Summary",
    "Additional recommendations",
    "Task correctness vs average cost",
    "Configurations",
    "By scorer",
  ]);
});

test("the result of a run: its facts, each configuration and each task under it", async () => {
  await open("result");
  expect(words()).toContain("4 tasks");
  expect(words()).toContain("Completed trials36 / 36 · 8 timed out");
  expect(words()).toContain("Total cost≥ $7.56");
  expect(words()).toContain("Target evaluatedworker implementer");
  const configurations = rowsOf("Configurations");
  expect(configurations[0]).toBe(
    "high-quality0.9212 graded–The report is of a version that did not work out which configuration is best$0.31",
  );
  // The first configuration is open: its trials, and how many ran into a time limit.
  expect(configurations[1]).toContain("Trials 12 / 12");
  expect(configurations[1]).toContain("Timed out 1");
  const correct = table("Task correctness");
  expect(within(correct).getAllByRole("row")).toHaveLength(5);
  expect(correct.textContent).toContain("1.00");
  expect(words()).toContain(
    "The judge (Opus 5.5) graded 36 trials; it is not validated, so its grades are not shown.",
  );
  // The id of a model is there on hover (AC1).
  expect(
    within(main())
      .getAllByTitle("claude-opus-5-5")
      .map((one) => one.textContent),
  ).toContain("Opus 5.5");
  expect(correct.textContent).toContain("*");
  expect(words()).toContain(
    "At least one trial had a check that ran into its time limit.",
  );
  expect(
    within(main())
      .getByRole("link", { name: "Checkout changes" })
      .getAttribute("href"),
  ).toBe(`/${SHOP.id}/benchmarks/checkout`);
});

/** What stands before the name of each configuration: the name of a mark, or letters. */
const marks = () =>
  [...table("Configurations").querySelectorAll("[data-strong]")].map((name) => [
    name.textContent,
    name.firstElementChild?.getAttribute("data-mark") ??
      name.firstElementChild?.getAttribute("data-letters"),
  ]);

test("a configuration has the mark of the agent it ran, or of the model where it names no agent", async () => {
  await open("result");
  expect(marks()).toEqual([
    ["high-quality", "mo"],
    ["balanced", "claude"],
    ["fast", "opencode"],
  ]);
});

test("a configuration the suite's file no longer has as it ran has no mark", async () => {
  await open("result-long-names");
  expect(marks().map(([, mark]) => mark)).toEqual([
    undefined,
    "claude",
    "opencode",
  ]);
});

/** What a report without a verdict has no answer to, by the name of its number. */
const NOT_WORKED_OUT = ["Overall recommendation", "Overall"];

test("a report of a version without a verdict opens as before, with a dash where the verdict would be", async () => {
  await open("result");
  for (const name of NOT_WORKED_OUT)
    expect(
      within(main()).getByRole("group", { name }).getAttribute("aria-disabled"),
    ).toBe("true");
  expect(words()).toContain("Started by–");
  expect(words()).toContain("Factory commit–");
  expect(words()).toContain("Most efficient–");
  expect(words()).toContain(
    "The report is of a version that did not work out which configuration is best",
  );
  expect(words()).not.toMatch(/Highest quality/);
});

test("a cost that was not reported and a configuration that did not run are said so", async () => {
  await open("result-gaps");
  expect(words()).toContain("≥ $3.72 · reported by 12 of 24");
  expect(words()).toContain("24 / 36 · 5 timed out · 12 did not run");
  expect(words()).toContain(
    "Not drawn: balanced (no trial of it ran); fast (no trial reported a cost).",
  );
  // What a run wrote is text: a tag in it is shown, never run.
  fireEvent.click(screen.getByRole("button", { name: "Open balanced" }));
  await pass();
  expect(words()).toContain("<script>alert(1)</script>");
  expect(main().querySelector("script")).toBeNull();
});

test("Export CSV hands out the trials of the run, as a file named by the run", async () => {
  const made: Blob[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((file) => {
    if (file instanceof Blob) made.push(file);
    return "blob:made";
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  const clicked: { name: string; href: string }[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push({
      name: this.download,
      href: this.getAttribute("href") ?? "",
    });
  });
  await open("result");
  const before = asked.length;
  fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
  expect(clicked).toEqual([{ name: "b-k3m9qa.csv", href: "blob:made" }]);
  expect(made[0]?.type).toBe("text/csv;charset=utf-8");
  expect(made[0]?.size).toBe(
    new Blob([trialsCsv(JSON.parse(JSON.stringify(RUN)))]).size,
  );
  // The file is made in the page: nothing is asked of the server for it.
  expect(asked.length).toBe(before);
});

test("a report that cannot be read: why, the way back, and no file to export", async () => {
  await open("result-unreadable");
  expect(words()).toContain("Run b-x4hn8s cannot be shown");
  expect(words()).toContain("Unexpected end of JSON input");
  const button = screen.getByRole("button", { name: "Export CSV" });
  expect(button.hasAttribute("disabled")).toBe(true);
});

test("a run of another factory is not shown here", async () => {
  await open("result-elsewhere");
  expect(words()).toContain("No benchmark run of this factory has this id.");
  expect(words()).not.toContain("Completed trials");
});

test("an answer that cannot be read", async () => {
  await open("cannot-be-read");
  await pass(60_000);
  expect(words()).toContain(
    "The server's answer about the benchmarks cannot be read.",
  );
});
