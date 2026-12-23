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
import { BENCHMARKS_BENCH } from "./benchmarks.bench.ts";
import { trialsCsv } from "./figures.ts";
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
  for (const id of BENCHMARKS_BENCH.keys())
    expect(seededServer(`benchmarks/${id}`), id).toBeDefined();
});

test("the runs of this factory are listed, each leading to its result", async () => {
  await open("runs");
  const rows = rowsOf("Benchmark runs");
  expect(rows).toHaveLength(3);
  expect(rows[0]).toContain("b-k3m9qa");
  expect(rows[0]).toContain("Checkout changes");
  expect(rows[0]).toContain("Written");
  expect(rows[0]).toContain("41 min");
  expect(rows[0]).toContain("7.56 USD");
  expect(rows[2]).toContain("Broken");
  expect(words()).not.toContain("b-elsewhere");
  expect(
    screen.getByRole("link", { name: "b-k3m9qa" }).getAttribute("href"),
  ).toBe(`/${SHOP.id}/benchmarks?run=b-k3m9qa`);
});

test("no run is ever said to have succeeded: a report says only that it was written", async () => {
  await open("runs");
  expect(words()).not.toMatch(/Succeeded|Complete/);
});

test("starting a run is a command to copy", async () => {
  await open("runs");
  fireEvent.click(screen.getByRole("button", { name: "Run a suite" }));
  await pass();
  expect(document.body.textContent).toContain("ofs bench <suite>");
});

test("the suites say their configurations, their tasks and where each starts", async () => {
  await open("runs");
  fireEvent.click(screen.getByRole("tab", { name: "Suites" }));
  await pass();
  expect(rowsOf("Configurations of Checkout changes")).toHaveLength(3);
  const tasks = rowsOf("Tasks of Checkout changes");
  expect(tasks).toHaveLength(4);
  expect(tasks[0]).toContain("example-org/storefront @ 3f2a9c1");
  expect(rowsOf("Tasks of Smoke")[0]).toContain("an empty folder");
  expect(words()).toContain("ofs bench checkout");
});

test("no run, and no suite: the page says what a suite is", async () => {
  await open("no-suite");
  expect(words()).toContain("No benchmark has run in this factory yet.");
  fireEvent.click(screen.getByRole("tab", { name: "Suites" }));
  await pass();
  expect(words()).toContain("This factory declares no benchmark suite.");
});

test("a server that does not give the suites or what a run cost: dashes and a notice", async () => {
  await open("fields-absent");
  const [first] = rowsOf("Benchmark runs");
  expect(first).toContain("b-k3m9qa");
  expect(first).not.toMatch(/USD|min/);
  fireEvent.click(screen.getByRole("tab", { name: "Suites" }));
  await pass();
  expect(words()).toContain("The factory's files could not be read");
});

test("the result of a run: its facts, each configuration and every trial", async () => {
  await open("result");
  expect(words()).toContain("Trials that ran36 of 36");
  expect(words()).toContain("Total cost$7.56");
  expect(words()).toContain("36 verdicts, unvalidated");
  const configurations = rowsOf("Configurations");
  expect(configurations[0]).toContain("high-quality");
  expect(configurations[0]).toContain("92%");
  expect(within(main()).getByText(/1 to 10 of 36 rows/)).toBeDefined();
  const heat = table("Trials passed, by task");
  expect(within(heat).getAllByRole("row")).toHaveLength(5);
  expect(
    screen.getByRole("link", { name: "All runs" }).getAttribute("href"),
  ).toBe(`/${SHOP.id}/benchmarks`);
});

test("a cost that was not reported and a configuration that did not run are said so", async () => {
  await open("result-gaps");
  expect(words()).toContain("$3.72, reported by 12 of 24 trials");
  expect(words()).toContain("cost not reported");
  expect(words()).toContain(
    "Not drawn: balanced (no trial of it ran); fast (no trial reported a cost).",
  );
  // What a run wrote is text: a tag in it is shown, never run.
  expect(main().querySelector("script")).toBeNull();
});

test("Export CSV hands out the trials shown, as a file named by the run", async () => {
  const made: Blob[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((file) => {
    made.push(file as Blob);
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

test("a report that cannot be read: why, and the way back", async () => {
  await open("result-unreadable");
  expect(words()).toContain("Run b-x4hn8s cannot be shown");
  expect(words()).toContain("Unexpected end of JSON input");
  expect(screen.queryByRole("button", { name: "Export CSV" })).toBeNull();
});

test("a run of another factory is not shown here", async () => {
  await open("result-elsewhere");
  expect(words()).toContain("No benchmark run of this factory has this id.");
  expect(words()).not.toContain("Trials that ran");
});

test("an answer that cannot be read", async () => {
  await open("cannot-be-read");
  await pass(60_000);
  expect(words()).toContain(
    "The server's answer about the benchmarks cannot be read.",
  );
});
