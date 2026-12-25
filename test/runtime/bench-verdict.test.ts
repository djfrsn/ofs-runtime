/**
 * What a benchmark run still owes after a limit or a kill (docs/measure.md): the verdict a judge at
 * its usage limit could not give, and the cost a killed runner took with it.
 */
import { expect, it, vi } from "vitest";
import { newEvent } from "../../src/exec/events.js";
import { describeMeasureEvent } from "../../src/exec/measure-log.js";
import { HarnessError } from "../../src/harness/errors.js";
import { openBenchStore } from "../../src/measure/paths.js";
import { AgentLimit } from "../../src/model/agent-limit.js";
import { benchHome } from "./bench-kit.js";
import { useTemp } from "./helpers.js";

const temp = useTemp();
const soon = (check: () => void) =>
  vi.waitFor(check, { timeout: 20_000, interval: 5 });
const looks = () => new Promise((resolve) => setTimeout(resolve, 150));

const TRY_OUT = ["--configuration", "small", "--trials", "1"];

type Bench = Awaited<ReturnType<typeof benchHome>>;
const benchStore = ({ entry, env }: Bench) =>
  openBenchStore({ name: entry.name, root: entry.path }, { env });

const atLimit = () =>
  new HarnessError("usage-limit", "claude-code", "limit", {
    limit: new AgentLimit("weekly limit", Date.now() + 3_600_000),
  });

it("gives a trial its verdict when the judge's usage limit is over, and its agent does not run again", async () => {
  const bench = await benchHome(temp, { tasks: 2, places: 1, judge: "wise" });
  bench.auto.on = true;
  bench.auto.judgeMeets = atLimit();
  const runId = await bench.queue(...TRY_OUT, "--task", "t01");
  // Nothing can go on before the limit is over, so a runner that drains ends.
  await bench.start({ drain: true }).ended;
  const waiting = bench.state(runId);
  expect(waiting.status).toBe("running");
  expect(waiting.trials).toMatchObject([
    { state: "ended", attempt: { ended: { outcome: "pass" } } },
  ]);
  const shown = await bench.cli(["bench", "show", runId]);
  expect(shown.out).toContain("1 without a verdict yet");
  expect(shown.out).toContain("weekly limit");
  expect(bench.judged).toHaveLength(1);

  delete bench.auto.judgeMeets;
  const store = benchStore(bench);
  store.agentLimits.over("claude-code");
  store.close();
  await bench.start({ drain: true }).ended;

  expect(bench.state(runId).status).toBe("succeeded");
  expect(bench.asked).toEqual(["small/t01"]);
  // The same trial was judged, and only its turn of the judge was asked again.
  expect(bench.judged).toEqual([bench.judged[0], bench.judged[0]]);
  const report = await bench.cli(["bench", "report", runId, "--json"]);
  const [trial] = JSON.parse(report.out).trials;
  expect(trial).toMatchObject({ outcome: "pass", judge: { graded: true } });
  expect(trial.judge.notRun).toBeUndefined();
  expect(trial.errors).toEqual([]);

  // The verdict is there, and nothing outside its own score event says what it was.
  const after = benchStore(bench);
  const [late] = after.eventsOf(runId, ["bench.run.trial.judged"]);
  after.close();
  expect(late?.payload).toEqual({
    configuration: "small",
    task: "t01",
    trial: 1,
    index: 1,
    graded: true,
  });
  expect(late && describeMeasureEvent(late)).toMatch(/judged: graded, hidden$/);
});

it("asks the judge once while its limit stands, and a cancelled run ends without the verdict", async () => {
  const bench = await benchHome(temp, { tasks: 1, places: 1, judge: "wise" });
  bench.auto.judgeMeets = atLimit();
  const runId = await bench.queue(...TRY_OUT);
  const runner = bench.start();
  await soon(() => expect(bench.turns).toHaveLength(1));
  bench.endAll();
  await soon(() =>
    expect(bench.state(runId).attempts[0]?.judgeWaitsFor).toBe("claude-code"),
  );
  await looks();
  // Nobody asks the judge again before the limit is over.
  expect(bench.judged).toHaveLength(1);
  const cancelled = await bench.cli(["bench", "cancel", runId]);
  expect(cancelled.code, cancelled.err).toBe(0);
  // A cancelled run does not wait for the verdict: it ends with what it has.
  await soon(() => expect(bench.state(runId).status).toBe("cancelled"));
  await runner.stop();
  expect(bench.runFile(runId, "report.json")).toBeDefined();
});

it("says that the cost of a trial is not known when its runner was killed, in the run's detail and in its report", async () => {
  const bench = await benchHome(temp, { tasks: 1, places: 1 });
  bench.auto.on = true;
  const runId = await bench.queue(...TRY_OUT);
  const cell = { configuration: "small", task: "t01", trial: 1 };
  const store = benchStore(bench);
  store.append(
    runId,
    [newEvent("bench.run.trial.started", { ...cell, index: 1 })],
    { runId },
  );
  store.close();
  await bench.start({ drain: true }).ended;
  expect(bench.state(runId)).toMatchObject({
    status: "succeeded",
    costUsd: 0.5,
    costUnknown: 1,
  });
  const shown = await bench.cli(["bench", "show", runId]);
  expect(shown.out).toContain(
    "cost not known: 1 trial ran in a runner that was killed",
  );
  const report = await bench.cli(["bench", "report", runId]);
  expect(report.out).toContain("**Cost not known**");
  expect(report.out).toContain("small / t01 #1");
});
