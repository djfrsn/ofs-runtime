/** What the Benchmarks page works out of a run, and the file it hands out. */
import { expect, test } from "vitest";
import {
  countsOf,
  durationWords,
  heatRows,
  judgeShare,
  passShare,
  secondsBetween,
  timedOutOf,
  trialsCsv,
  trialsOf,
} from "./figures.ts";
import {
  benchmarksOf,
  type ConfigurationData,
  measurePath,
  type RunData,
  type TrialData,
} from "./reads.ts";

const trial = (
  at: number,
  outcome: string,
  other: Partial<TrialData> = {},
) => ({
  trial: at,
  outcome,
  ran: true,
  durationMs: 1500,
  costUsd: 0.25,
  ...other,
});

const configuration = (
  name: string,
  other: Partial<ConfigurationData> = {},
) => ({
  name,
  overrides: "",
  trials: 2,
  ran: 2,
  pass: 1,
  fail: 1,
  codePassRate: 0.5,
  costUsd: 0.5,
  costReported: 2,
  meanDurationMs: 1500,
  ...other,
});

const run = (other: Partial<RunData> = {}): RunData => ({
  factory: { id: "shop-1" },
  runId: "b-one",
  suite: { slug: "checkout", name: "Checkout" },
  target: "worker implementer",
  trialsPerTask: 2,
  configurations: [configuration("careful"), configuration("fast")],
  tasks: [{ slug: "export", title: "Export" }],
  cells: [
    {
      configuration: "careful",
      task: "export",
      trials: [trial(1, "pass"), trial(2, "fail", { reason: "check failed" })],
    },
    {
      configuration: "fast",
      task: "export",
      trials: [trial(1, "error", { ran: false, costUsd: null })],
    },
  ],
  judge: { verdicts: 0, costUsd: null, costReported: 0 },
  chart: { points: [], omitted: [] },
  ...other,
});

test("the share that passed counts only the trials a check decided", () => {
  expect(passShare([trial(1, "pass"), trial(2, "fail")])).toBe(0.5);
  expect(passShare([trial(1, "pass"), trial(2, "error")])).toBe(1);
  expect(passShare([trial(1, "error"), trial(2, "not-run")])).toBeNull();
  expect(passShare([])).toBeNull();
});

test("a row for each task and a value for each configuration; no cell, no value", () => {
  expect(heatRows(run())).toEqual([
    { label: "export", values: [0.5, null], marked: [false, false] },
  ]);
  expect(heatRows(run({ cells: [] }))).toEqual([
    { label: "export", values: [null, null], marked: [false, false] },
  ]);
});

test("a cost nobody reported is null, not zero", () => {
  expect(countsOf(run())).toEqual({
    trials: 4,
    ran: 4,
    costUsd: 1,
    costReported: 4,
  });
  const silent = configuration("silent", { costUsd: null, costReported: 0 });
  expect(countsOf(run({ configurations: [silent] })).costUsd).toBeNull();
});

test("seconds between two times; null when one is missing or no time", () => {
  expect(
    secondsBetween("2026-01-01T00:00:00.000Z", "2026-01-01T00:01:30.500Z"),
  ).toBe(90.5);
  expect(secondsBetween(undefined, "2026-01-01T00:00:00.000Z")).toBeNull();
  expect(secondsBetween("yesterday", "2026-01-01T00:00:00.000Z")).toBeNull();
});

test("the file has a line for each trial; what was not recorded is an empty cell", () => {
  expect(trialsCsv(run()).split("\r\n")).toEqual([
    "run,suite,configuration,task,trial,outcome,ran,reason,duration_ms,cost_usd,judge,timed_out",
    "b-one,checkout,careful,export,1,pass,true,,1500,0.25,,",
    "b-one,checkout,careful,export,2,fail,true,check failed,1500,0.25,,",
    "b-one,checkout,fast,export,1,error,false,,1500,,,",
    "",
  ]);
});

test("a cell with a comma, a quote or a line break is quoted, and its quotes doubled", () => {
  const cells = [
    {
      configuration: 'the "fast" one',
      task: "a,b",
      trials: [trial(1, "fail", { reason: "first line\nsecond" })],
    },
  ];
  expect(trialsCsv(run({ cells })).split("\r\n")[1]).toBe(
    'b-one,checkout,"the ""fast"" one","a,b",1,fail,true,"first line\nsecond",1500,0.25,,',
  );
});

test("a text that a spreadsheet would run as a formula is made text; a number is left", () => {
  const cells = [
    {
      configuration: "=HYPERLINK(1)",
      task: "@task",
      trials: [
        trial(1, "fail", { reason: "-1+1", judge: "+ok", costUsd: -0.5 }),
      ],
    },
  ];
  expect(trialsCsv(run({ cells })).split("\r\n")[1]).toBe(
    "b-one,checkout,'=HYPERLINK(1),'@task,1,fail,true,'-1+1,1500,-0.5,'+ok,",
  );
});

test("the path names the factory, and the run when one is opened", () => {
  expect(measurePath("shop 1", null)).toBe("/api/measure?factory=shop+1");
  expect(measurePath("shop-1", "b-one")).toBe(
    "/api/measure?factory=shop-1&run=b-one",
  );
});

const row = (factory: string, runId: string) => ({
  factory: { id: factory },
  runId,
  suite: "Checkout",
  configurations: 1,
  tasks: 1,
  trials: 1,
});

test("only the runs of this factory are listed, and no run is opened unasked", () => {
  const answer = {
    now: "",
    runs: [row("shop-1", "b-one"), row("docs-2", "b-two")],
    run: run(),
  };
  const shown = benchmarksOf(answer, "shop-1", null);
  expect(shown.runs.map(({ runId }) => runId)).toEqual(["b-one"]);
  expect(shown.run).toBeUndefined();
  expect(shown.runProblem).toBeUndefined();
  expect(shown.suites).toBeUndefined();
});

test("a run of another factory is not shown; the page says that there is none", () => {
  const answer = { now: "", runs: [], run: run({ factory: { id: "docs-2" } }) };
  const shown = benchmarksOf(answer, "shop-1", "b-one");
  expect(shown.run).toBeUndefined();
  expect(shown.runProblem).toBe(
    "No benchmark run of this factory has this id.",
  );
  expect(benchmarksOf(answer, "docs-2", "b-one").run?.runId).toBe("b-one");
});

test("why a report cannot be read is what the server said", () => {
  const answer = {
    now: "",
    runs: [],
    runProblem: { runId: "b-one", message: "the file is cut off" },
  };
  expect(benchmarksOf(answer, "shop-1", "b-one").runProblem).toBe(
    "the file is cut off",
  );
});

test("the judge's share counts only the trials it gave a verdict on", () => {
  const judged = (judgePassed?: boolean) =>
    trial(1, "pass", judgePassed === undefined ? {} : { judgePassed });
  expect(judgeShare([judged(true), judged(false), judged()])).toBe(0.5);
  expect(judgeShare([judged()])).toBeNull();
  const cells = [
    {
      configuration: "careful",
      task: "export",
      trials: [judged(true), judged(true)],
    },
  ];
  expect(heatRows(run({ cells }), judgeShare)).toEqual([
    { label: "export", values: [1, null], marked: [false, false] },
  ]);
});

test("a trial whose check ran into its time limit marks its cell and its line of the file", () => {
  const cells = [
    {
      configuration: "careful",
      task: "export",
      trials: [trial(1, "pass"), trial(2, "fail", { timedOut: true })],
    },
  ];
  const late = run({ cells });
  expect(heatRows(late)[0]?.marked).toEqual([true, false]);
  expect(timedOutOf(trialsOf(late, "careful"))).toBe(1);
  expect(timedOutOf(trialsOf(late, "fast"))).toBe(0);
  expect(trialsCsv(late).split("\r\n")[2]).toBe(
    "b-one,checkout,careful,export,2,fail,true,,1500,0.25,,true",
  );
});

test("how long a run took, in the words of a list", () => {
  const from = "2026-01-01T00:00:00.000Z";
  expect(durationWords(from, "2026-01-01T02:14:10.000Z")).toBe("2h 14m");
  expect(durationWords(from, "2026-01-01T01:02:00.000Z")).toBe("1h 02m");
  expect(durationWords(from, "2026-01-01T00:38:00.000Z")).toBe("38m");
  expect(durationWords(from, "2026-01-01T00:00:12.000Z")).toBe("12s");
  expect(durationWords(from, undefined)).toBeUndefined();
  expect(durationWords("2026-01-02T00:00:00.000Z", from)).toBeUndefined();
});
