/** Queued benchmark runs (docs/measure.md), from `ofs bench` to the report, with an agent the test plays. */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { newEvent } from "../../src/exec/events.js";
import { HarnessError } from "../../src/harness/errors.js";
import { openBenchStore } from "../../src/measure/paths.js";
import { AgentLimit } from "../../src/model/agent-limit.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { benchHome } from "./bench-kit.js";
import { passChecks, put, writeSuite } from "./bench-suite-kit.js";
import { gitIn, useTemp, writeFactory } from "./helpers.js";

const temp = useTemp();
const soon = (check: () => void) =>
  vi.waitFor(check, { timeout: 20_000, interval: 5 });
/** Long enough for the runner to look many times, at 5 ms a look. */
const looks = () => new Promise((resolve) => setTimeout(resolve, 150));

type Bench = Awaited<ReturnType<typeof benchHome>>;

/** The trials that run by the run's log: `small/t01#1`. */
const running = (bench: Bench, runId: string) =>
  bench
    .state(runId)
    .trials.filter((trial) => trial.state === "running")
    .map((t) => `${t.configuration}/${t.task}#${t.trial}`);

const benchStore = ({ entry, env }: Bench) =>
  openBenchStore({ name: entry.name, root: entry.path }, { env });

/** A runner that gets no answer when it reads the factory for a run, until the test calls `release`. */
function startHeld(bench: Bench) {
  const runtime = bench.open();
  const { source } = runtime;
  /** The factories that were read for a run, also those whose answer is held. */
  const read: string[] = [];
  let answer: (() => void) | undefined;
  const released = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const release = () => answer?.();
  onTestFinished(release);
  vi.spyOn(runtime, "source").mockImplementation(async (...asked) => {
    const forRun = asked[2]?.at !== undefined;
    if (forRun) read.push(asked[0].name);
    if (forRun && asked[0].id === bench.entry.id) await released;
    return source.apply(runtime, asked);
  });
  return { ...bench.start({ runtime }), read, release };
}

/** Queues a real task, which the runner starts. */
async function realTask(bench: Bench): Promise<void> {
  const queued = await bench.cli(["run", "a real task", "--detach"]);
  expect(queued.code, queued.err).toBe(0);
}

describe("a queued benchmark run", () => {
  it("is run by the runner after the terminal that queued it was closed", async () => {
    const bench = await benchHome(temp, { places: 8 });
    bench.auto.on = true;
    const queued = await bench.cli([
      "bench",
      "core",
      "--name",
      "Which model",
      "--configuration",
      "small",
    ]);
    expect(queued.code, queued.err).toBe(0);
    expect(queued.err).toContain("no runner is running on this machine");
    const runId = /b-[a-z0-9]+/.exec(queued.out)?.[0] ?? "";
    expect(bench.state(runId)).toMatchObject({
      status: "queued",
      queuedBy: { kind: "person" },
      plan: {
        name: "Which model",
        kind: "comparison",
        trials: 3,
        factory: { branch: "main" },
      },
    });
    expect(bench.asked).toEqual([]);

    await bench.start({ drain: true }).ended;

    expect(bench.asked).toHaveLength(60);
    expect(bench.state(runId)).toMatchObject({
      status: "succeeded",
      costUsd: 30,
    });
    const report = await bench.cli(["bench", "report", runId]);
    expect(report.out).toContain('Run "Which model" of the factory at commit');
    expect(report.out).toContain("60/60");
  });

  it("does what its plan says, whatever became of the suite's files since", async () => {
    const bench = await benchHome(temp, { tasks: 3 });
    bench.auto.on = true;
    const runId = await bench.queue(
      "--configuration",
      "small",
      "--trials",
      "1",
    );
    writeSuite(bench.factory, { tasks: 1, configurations: ["other"] });
    put(
      join(bench.factory, "benchmarks/core/tasks/t01.yaml"),
      "title: Other\nprompt: Do t99.\nsuccessCriteria: x\n",
    );
    bench.commit("another suite");
    await bench.start({ drain: true }).ended;
    expect(bench.asked.toSorted()).toEqual([
      "small/t01",
      "small/t02",
      "small/t03",
    ]);
    expect(bench.state(runId).status).toBe("succeeded");
  });

  it("reads the factory from the head of the branch a person names", async () => {
    const bench = await benchHome(temp, { tasks: 2 });
    bench.auto.on = true;
    gitIn(bench.repo, "checkout", "-q", "-b", "wider");
    writeSuite(bench.factory, { tasks: 3 });
    const head = bench.commit("a third task");
    gitIn(bench.repo, "checkout", "-q", "main");
    const runId = await bench.queue(
      "--configuration",
      "small",
      "--trials",
      "1",
      "--branch",
      "wider",
    );
    expect(bench.state(runId).plan).toMatchObject({
      factory: { commit: head, branch: "wider" },
      tasks: ["t01", "t02", "t03"],
    });
    const none = await bench.cli(["bench", "core", "--branch", "nowhere"]);
    expect(none.code).toBe(2);
    expect(none.err).toContain("cannot be read from branch nowhere");
  });

  it("is refused for a factory whose changes are in no commit", async () => {
    const bench = await benchHome(temp);
    writeSuite(bench.factory, { tasks: 21 });
    const refused = await bench.cli(["bench", "core"]);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("has changes that are in no commit");
  });
});

describe("the places trials take", () => {
  it("give the next free one to a real task", async () => {
    const bench = await benchHome(temp, { places: 2 });
    const runId = await bench.queue();
    bench.start();
    await soon(() => expect(bench.turns).toHaveLength(2));
    await realTask(bench);
    await looks();
    // Nothing that runs is stopped for it.
    expect(bench.asked).toEqual(["small/t01", "large/t01"]);
    bench.turns[0]?.end();
    await soon(() => expect(bench.asked).toHaveLength(3));
    expect(bench.asked[2]).toBe("task/implement");
    expect(running(bench, runId)).toEqual(["large/t01#1"]);
  });

  it("that a factory keeps for benchmarks are filled before its queued tasks, and lent while no trial wants one", async () => {
    const bench = await benchHome(temp, {
      places: 2,
      configurations: ["small"],
    });
    const queue = async (...args: string[]) => {
      const { code, err } = await bench.cli(["queue", ...args]);
      expect(code, err).toBe(0);
    };
    await queue("slots", "total", "2");
    await queue("slots", "benchmarks", "1");
    for (let n = 0; n < 4; n += 1) await realTask(bench);
    bench.start();
    await soon(() => expect(bench.turns).toHaveLength(2));
    expect(bench.asked).toEqual(["task/implement", "task/implement"]);
    const runId = await bench.queue();
    await looks();
    // Nothing that runs is stopped for it; the next that frees is its own, and only that one.
    expect(bench.asked).toHaveLength(2);
    bench.turns[0]?.end();
    await soon(() => expect(running(bench, runId)).toEqual(["small/t01#1"]));
    await looks();
    expect(running(bench, runId)).toHaveLength(1);
    bench.turns[0]?.end();
    await soon(() =>
      expect(
        bench.asked.filter((one) => one === "task/implement"),
      ).toHaveLength(3),
    );
    expect(running(bench, runId)).toHaveLength(1);
  });

  it("are the first free ones for a run that a person starts now, and no running task is stopped", async () => {
    const bench = await benchHome(temp, { places: 1 });
    // The place gets free while the run is still being read.
    const runner = startHeld(bench);
    await realTask(bench);
    await soon(() => expect(bench.asked).toEqual(["task/implement"]));
    await realTask(bench);
    const runId = await bench.queue();
    await looks();
    const now = await bench.cli(["bench", "now", runId]);
    expect(now.code, now.err).toBe(0);
    await looks();
    expect(bench.asked).toEqual(["task/implement"]);
    bench.turns[0]?.end();
    await soon(() => expect(runner.lines.join("\n")).toContain("waiting_gate"));
    await looks();
    expect(bench.asked).toEqual(["task/implement"]);
    expect(runner.read).toEqual(["benched"]);
    runner.release();
    await soon(() => expect(bench.asked).toHaveLength(2));
    // The first task went on to its gate, and the second still waits.
    expect(bench.asked[1]).toBe("small/t01");
  });

  it("are asked for at once with --now", async () => {
    const bench = await benchHome(temp);
    const runId = await bench.queue("--now");
    expect(bench.state(runId).now).toBe(true);
  });

  it("let the configurations do the same task and trial at the same time", async () => {
    const bench = await benchHome(temp, { places: 5 });
    const runId = await bench.queue();
    bench.start();
    await soon(() => expect(bench.turns).toHaveLength(4));
    await looks();
    // The fifth place is free: the next pair has no room for both.
    expect(running(bench, runId)).toEqual([
      "small/t01#1",
      "large/t01#1",
      "small/t01#2",
      "large/t01#2",
    ]);
    bench.turns[0]?.end();
    await soon(() => expect(bench.turns).toHaveLength(5));
    expect(running(bench, runId).slice(-2)).toEqual([
      "small/t01#3",
      "large/t01#3",
    ]);
  });

  it("are filled one by one when there never is room for every configuration", async () => {
    const bench = await benchHome(temp, { places: 1 });
    const runId = await bench.queue();
    bench.start();
    for (const next of ["small/t01#1", "large/t01#1", "small/t01#2"]) {
      await soon(() => expect(running(bench, runId)).toEqual([next]));
      await soon(() => expect(bench.turns).toHaveLength(1));
      bench.turns[0]?.end();
    }
  });
});

describe("a run whose runner stops", () => {
  it("goes on: no finished trial is run again, and one that was cut is, and is counted as cut", async () => {
    const bench = await benchHome(temp, { places: 2 });
    const runId = await bench.queue();
    const first = bench.start();
    await soon(() => expect(bench.turns).toHaveLength(2));
    bench.endAll();
    await soon(() =>
      expect(running(bench, runId)).toEqual(["small/t01#2", "large/t01#2"]),
    );
    await soon(() => expect(bench.turns).toHaveLength(2));
    await first.stop();
    const stopped = bench.state(runId);
    expect(stopped.status).toBe("running");
    expect(stopped.attempts.map(({ ended }) => ended?.cut)).toEqual([
      undefined,
      undefined,
      true,
      true,
    ]);

    bench.start();
    await soon(() =>
      expect(running(bench, runId)).toEqual(["small/t01#2", "large/t01#2"]),
    );
    const again = bench.state(runId);
    expect(again.trials.slice(0, 2).map((t) => t.attempt?.index)).toEqual([
      1, 2,
    ]);
    expect(again.trials.slice(2, 4).map((t) => t.attempt?.index)).toEqual([
      5, 6,
    ]);
    const cut = JSON.parse(
      readFileSync(
        bench.runFile(runId, "trials/trial-3/trial.json") ?? "",
        "utf8",
      ),
    );
    expect(cut).toMatchObject({ outcome: "not-run", ran: false, cut: true });
  });

  it("cuts a trial that a killed runner left without its end, and takes one that had written its record", async () => {
    const bench = await benchHome(temp, { tasks: 2, places: 1 });
    bench.auto.on = true;
    const runId = await bench.queue(
      "--configuration",
      "small",
      "--trials",
      "1",
    );
    // What a runner that was killed leaves: two trials that began, one of them with its record.
    const store = benchStore(bench);
    const cell = { configuration: "small", trial: 1 };
    store.append(
      runId,
      [
        newEvent("bench.run.trial.started", { ...cell, task: "t01", index: 1 }),
        newEvent("bench.run.trial.started", { ...cell, task: "t02", index: 2 }),
      ],
      { runId },
    );
    const { dir } = store.paths;
    store.close();
    mkdirSync(join(dir, "trials", runId, "trial-1", "agent"), {
      recursive: true,
    });
    const kept = {
      ...cell,
      task: "t02",
      outcome: "pass",
      ran: true,
      usage: {},
      checks: [],
      judge: { validated: false },
      errors: [],
      repos: [],
      turns: 1,
      gateAnswers: [],
    };
    put(
      join(dir, "runs", runId, "trials/trial-2/trial.json"),
      JSON.stringify(kept),
    );

    await bench.start({ drain: true }).ended;

    expect(bench.asked).toEqual(["small/t01"]);
    expect(
      bench
        .state(runId)
        .attempts.map(({ task, index, ended }) => [
          task,
          index,
          ended?.outcome,
        ]),
    ).toEqual([
      ["t01", 1, "not-run"],
      ["t02", 2, "pass"],
      ["t01", 3, "pass"],
    ]);
    const report = await bench.cli(["bench", "report", runId, "--json"]);
    expect(JSON.parse(report.out).summary[0]).toMatchObject({
      pass: 2,
      notRun: 1,
    });
  });

  it("waits while its agent is at a usage limit, and starts nothing until it is over", async () => {
    const bench = await benchHome(temp, { places: 2 });
    const runId = await bench.queue();
    const runner = bench.start({ drain: true });
    await soon(() => expect(bench.turns).toHaveLength(2));
    const limit = new AgentLimit("weekly limit", Date.now() + 3_600_000);
    const refused = new HarnessError("usage-limit", "claude-code", "limit", {
      limit,
    });
    bench.endAll(refused);
    // Nothing can go on, so a runner that drains ends.
    await runner.ended;
    const waiting = bench.state(runId);
    expect(waiting).toMatchObject({
      status: "running",
      waiting: { reason: "claude-code reached its weekly limit" },
    });
    expect(waiting.attempts.map(({ ended }) => ended?.cut)).toEqual([
      true,
      true,
    ]);
    expect((await bench.cli(["bench", "show", runId])).out).toContain(
      "waits: claude-code reached its weekly limit",
    );

    const store = benchStore(bench);
    store.agentLimits.over("claude-code");
    store.close();
    bench.start();
    await soon(() =>
      expect(running(bench, runId)).toEqual(["small/t01#1", "large/t01#1"]),
    );
  });
});

describe("a run behind one that waits for places", () => {
  it("still has its lost trial taken up and its report written", async () => {
    const bench = await benchHome(temp, { places: 1 });
    const first = await bench.queue();
    const second = await bench.queue();
    // A killed runner left a trial of the second run, and a person cancelled the run since.
    const cell = { configuration: "small", task: "t01", trial: 1 };
    const store = benchStore(bench);
    store.append(
      second,
      [newEvent("bench.run.trial.started", { ...cell, index: 1 })],
      { runId: second },
    );
    store.close();
    await bench.cli(["bench", "cancel", second]);
    const runner = bench.start();
    await soon(() => expect(bench.state(second).status).toBe("cancelled"));
    expect(bench.state(second).attempts).toMatchObject([
      { index: 1, ended: { cut: true } },
    ]);
    expect(bench.runFile(second, "report.json")).toBeDefined();
    await soon(() => expect(running(bench, first)).toHaveLength(1));
    expect(bench.asked).toHaveLength(1);
    await runner.stop();
  });

  it("starts when the first waits only for the share of its own factory", async () => {
    const bench = await benchHome(temp, {
      places: 3,
      configurations: ["small"],
    });
    const other = writeFactory(join(bench.repo, "other"), {
      name: "other",
      repositories: [],
    });
    writeSuite(other, { configurations: ["large"] });
    bench.commit("another factory");
    const { factory: second } = await registerFactory(other, {
      env: bench.env,
    });
    await passChecks(second, bench.env);
    await updateConfig(bench.env, (config) => {
      config.limits.factories = { benched: 1 };
    });
    await bench.queue();
    await bench.queue("--factory", "other");
    // The second leaves the first its place all the same.
    const runner = startHeld(bench);
    await soon(() => expect(runner.read).toEqual(["benched"]));
    await looks();
    expect(bench.turns).toEqual([]);
    runner.release();
    await soon(() => expect(bench.turns).toHaveLength(3));
    const names = bench.turns.map(({ name }) => name).toSorted();
    expect(names).toEqual(["large/t01", "large/t01", "small/t01"]);
    await runner.stop();
  });
});

describe("a run a person cancels", () => {
  it("finishes the trials that run, starts no other and keeps the results, marked incomplete", async () => {
    const bench = await benchHome(temp, { places: 2 });
    const runId = await bench.queue();
    const runner = bench.start();
    await soon(() => expect(bench.turns).toHaveLength(2));
    const cancelled = await bench.cli(["bench", "cancel", runId]);
    expect(cancelled.code, cancelled.err).toBe(0);
    expect(bench.state(runId).status).toBe("cancelling");
    await looks();
    expect(bench.turns).toHaveLength(2);
    bench.endAll();
    await soon(() => expect(bench.state(runId).status).toBe("cancelled"));
    await runner.stop();
    expect(bench.asked).toHaveLength(2);
    const report = await bench.cli(["bench", "report", runId]);
    expect(report.out).toContain(
      "**Incomplete**: the run was cancelled, and 118 trial(s) of its plan did not run.",
    );
    expect(report.out).toContain("1/1 (100%)");
    const twice = await bench.cli(["bench", "cancel", runId]);
    expect(twice.err).toContain(`benchmark run ${runId} is over`);
  });

  it("is over at once when none of its trials began", async () => {
    const bench = await benchHome(temp);
    const runId = await bench.queue();
    await bench.cli(["bench", "cancel", runId]);
    expect(bench.state(runId).status).toBe("cancelled");
    await bench.start({ drain: true }).ended;
    expect(bench.asked).toEqual([]);
  });
});
